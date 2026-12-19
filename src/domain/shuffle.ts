import { createSeededRandom } from "./random";
import { scoreRediscovery, type RediscoveryItem } from "./rediscovery";

export const DEFAULT_MAX_TRACKS = 250;
export const DEFAULT_MAX_ALBUMS = 20;
export type ShuffleTrack = { id: string; albumId: string; primaryArtistId: string; discNumber: number; trackNumber: number; playableRef: string; title: string };
export type ShuffleAlbum = { id: string; title: string; tracks: readonly ShuffleTrack[]; orderVerified: boolean; playCount: number; lastPlayedAt: Date; isFavourite: boolean };
export type ShufflePlan = { tracks: ShuffleTrack[]; totalEligibleCount: number; queuedCount: number; remainingEligibleCount: number; skippedAlbums: { id: string; reason: string }[]; disableNativeShuffle: boolean; unavoidableRepeats?: number; algorithmVersion?: "v1" };
function cap(value: number | undefined, max: number): number { return Math.max(0, Math.min(max, value ?? max)); }
function unique(tracks: readonly ShuffleTrack[]): ShuffleTrack[] { return [...new Map([...tracks].sort((a,b)=>a.id.localeCompare(b.id)).map(t=>[t.id,t])).values()]; }
function shuffle<T>(input: readonly T[], seed: number): T[] { const a=[...input], r=createSeededRandom(seed); for(let i=a.length-1;i>0;i--){const j=Math.floor(r.next()*(i+1));[a[i],a[j]]=[a[j]!,a[i]!];} return a; }
function plan(tracks: ShuffleTrack[], total: number, skippedAlbums: ShufflePlan["skippedAlbums"]=[], disableNativeShuffle=false, extra: Pick<ShufflePlan,"unavoidableRepeats"|"algorithmVersion">={}): ShufflePlan { return {tracks,totalEligibleCount:total,queuedCount:tracks.length,remainingEligibleCount:Math.max(0,total-tracks.length),skippedAlbums,disableNativeShuffle,...extra}; }
export function verifyAndOrderAlbumTracks(tracks: readonly ShuffleTrack[]): ShuffleTrack[] | null {
  const positions=new Set<string>();
  for(const t of tracks){if(!Number.isInteger(t.discNumber)||t.discNumber<=0||!Number.isInteger(t.trackNumber)||t.trackNumber<=0)return null;const p=`${t.discNumber}:${t.trackNumber}`;if(positions.has(p))return null;positions.add(p);}
  return [...tracks].sort((a,b)=>a.discNumber-b.discNumber||a.trackNumber-b.trackNumber||a.id.localeCompare(b.id));
}
export function planTrackShuffle(tracks: readonly ShuffleTrack[], options:{seed:number;maxTracks?:number}):ShufflePlan { const all=unique(tracks);return plan(shuffle(all,options.seed).slice(0,cap(options.maxTracks,DEFAULT_MAX_TRACKS)),all.length); }
export function planAlbumShuffle(albums: readonly ShuffleAlbum[], options:{seed:number;maxAlbums?:number;maxTracks?:number}):ShufflePlan {
 const skipped:ShufflePlan["skippedAlbums"]=[], good:{album:ShuffleAlbum;tracks:ShuffleTrack[]}[]=[];
 for(const a of albums){const ordered=a.orderVerified?verifyAndOrderAlbumTracks(a.tracks):null;if(!ordered){skipped.push({id:a.id,reason:"unverified track order"});continue;}good.push({album:a,tracks:ordered});}
 const ordered=shuffle(good.sort((a,b)=>a.album.id.localeCompare(b.album.id)),options.seed), tracks:ShuffleTrack[]=[];let count=0;
 for(const item of ordered){if(count>=cap(options.maxAlbums,DEFAULT_MAX_ALBUMS))break;if(item.tracks.length>cap(options.maxTracks,DEFAULT_MAX_TRACKS)-tracks.length){skipped.push({id:item.album.id,reason:"album exceeds remaining track budget"});continue;}tracks.push(...item.tracks);count++;}
 return plan(tracks,good.reduce((n,x)=>n+x.tracks.length,0),skipped,true);
}
export function planBalancedTrackShuffle(tracks:readonly ShuffleTrack[],options:{seed:number;maxTracks?:number}):ShufflePlan {const a=shuffle(unique(tracks),options.seed).slice(0,cap(options.maxTracks,DEFAULT_MAX_TRACKS)), out:ShuffleTrack[]=[];while(a.length){let i=out.length?a.findIndex(t=>t.primaryArtistId!==out[out.length-1]!.primaryArtistId):0;if(i<0)i=0;out.push(a.splice(i,1)[0]!);}let repeats=0;for(let i=1;i<out.length;i++)if(out[i]!.primaryArtistId===out[i-1]!.primaryArtistId)repeats++;return plan(out,unique(tracks).length,[],false,{unavoidableRepeats:repeats});}
export function planRediscoveryShuffle(items:readonly (ShuffleTrack & RediscoveryItem)[],options:{seed:number;now:Date;maxTracks?:number}):ShufflePlan {const ranked=scoreRediscovery(items, {now:options.now,seed:options.seed,entity:"track"}), map=new Map(items.map(i=>[i.id,i]));const tracks=ranked.slice(0,cap(options.maxTracks,DEFAULT_MAX_TRACKS)).map(i=>map.get(i.id)!);return plan(tracks,ranked.length,[],false,{algorithmVersion:"v1"});}
export function planSurpriseMe(albums:readonly ShuffleAlbum[],options:{seed:number;maxTracks?:number}):ShufflePlan {const checked=albums.map(a=>({a,t:a.orderVerified?verifyAndOrderAlbumTracks(a.tracks):null})),skipped:ShufflePlan["skippedAlbums"]=[];const eligible=checked.flatMap(({a,t})=>{if(!t){skipped.push({id:a.id,reason:"unverified track order"});return [];}if(t.length>cap(options.maxTracks,DEFAULT_MAX_TRACKS)){skipped.push({id:a.id,reason:"album exceeds track budget"});return [];}return [{a,t}];});const selected=shuffle(eligible.sort((x,y)=>x.a.id.localeCompare(y.a.id)),options.seed)[0];return plan(selected?.t??[],eligible.reduce((n,x)=>n+x.t.length,0),skipped,true);}
