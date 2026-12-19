import { describe, expect, it } from "vitest";
import { createSeededRandom } from "../random";
import { scoreRediscovery } from "../rediscovery";
import { planAlbumShuffle, planBalancedTrackShuffle, planRediscoveryShuffle, planTrackShuffle, verifyAndOrderAlbumTracks } from "../shuffle";

describe("deterministic shuffle primitives", () => {
  it("keeps the Mulberry32 golden vector stable", () => {
    const rng = createSeededRandom(1);
    expect([rng.next(), rng.next(), rng.next()]).toEqual([0.6270739405881613, 0.002735721180215478, 0.5274470399599522]);
  });
  it("scores only eligible rediscovery entities and explains the score", () => {
    const now = new Date("2025-01-01T00:00:00Z");
    const item = { id: "x", playCount: 2, lastPlayedAt: new Date("2024-09-01T00:00:00Z"), isFavourite: true };
    expect(scoreRediscovery([item], { now, seed: 3, entity: "track" })).toHaveLength(1);
    expect(scoreRediscovery([{ ...item, lastPlayedAt: now }], { now, seed: 3, entity: "track" })).toHaveLength(0);
  });
  it("deduplicates tracks deterministically and verifies order positions", () => {
    const tracks = ["b", "a", "a"].map((id, i) => ({ id, albumId: "z", primaryArtistId: "p", discNumber: 1, trackNumber: i + 1, playableRef: id, title: id }));
    expect(planTrackShuffle(tracks, { seed: 9 }).tracks).toHaveLength(2);
    expect(verifyAndOrderAlbumTracks([{...tracks[0]!, trackNumber: 1}, {...tracks[1]!, trackNumber: 1}])).toBeNull();
  });
  it("uses rediscovery v1 scoring and id tie-breaking", () => {
    const now = new Date("2025-01-01T00:00:00Z");
    const item = { id: "b", playCount: 2, lastPlayedAt: new Date("2024-01-01T00:00:00Z"), isFavourite: false, trackCount: 1 };
    const expected = scoreRediscovery([item], { now, seed: 3, entity: "album" })[0]!;
    expect(expected.score).toBeCloseTo(0.6330446162051249, 12);
    const ranked = scoreRediscovery([{...item,id:"z"},{...item,id:"a"}], { now, seed: 3, entity: "album" });
    expect(ranked.map(x=>x.id)).toEqual([...ranked].sort((a,b)=>b.score-a.score||a.id.localeCompare(b.id)).map(x=>x.id));
  });
  it("varies track shuffle order for different seeds", () => {
    const tracks = Array.from({length:20},(_,i)=>({id:String(i),albumId:"a",primaryArtistId:"p",discNumber:1,trackNumber:i+1,playableRef:"r",title:String(i)}));
    expect(planTrackShuffle(tracks,{seed:1}).tracks.map(t=>t.id)).not.toEqual(planTrackShuffle(tracks,{seed:2}).tracks.map(t=>t.id));
  });
  it("caps tracks and complete albums, skipping albums that cannot fit", () => {
    const tracks = (albumId:string,n:number)=>Array.from({length:n},(_,i)=>({id:`${albumId}-${i}`,albumId,primaryArtistId:"p",discNumber:1,trackNumber:i+1,playableRef:"r",title:"t"}));
    expect(planTrackShuffle(tracks("t",300),{seed:1}).tracks).toHaveLength(250);
    const albums = Array.from({length:21},(_,i)=>({id:`a${i}`,title:"",tracks:tracks(`a${i}`,1),orderVerified:true,playCount:0,lastPlayedAt:new Date(0),isFavourite:false}));
    expect(planAlbumShuffle(albums,{seed:4}).queuedCount).toBe(20);
    const plan=planAlbumShuffle([{...albums[0]!,tracks:tracks("big",251)},{...albums[1]!,id:"small",tracks:tracks("small",1)}],{seed:1});
    expect(plan.tracks.map(t=>t.albumId)).toEqual(["small"]);
    expect(plan.skippedAlbums).toContainEqual({id:"a0",reason:"album exceeds remaining track budget"});
  });
  it("reports unavoidable artist repeats and orders rediscovery tracks by score", () => {
    const tracks = ["a","b","c"].map((id,i)=>({id,albumId:"x",primaryArtistId:"same",discNumber:1,trackNumber:i+1,playableRef:"r",title:id,playCount:2,lastPlayedAt:new Date("2020-01-01"),isFavourite:false}));
    expect(planBalancedTrackShuffle(tracks,{seed:1}).unavoidableRepeats).toBe(2);
    const now=new Date("2025-01-01");
    expect(planRediscoveryShuffle(tracks,{seed:8,now}).tracks.map(t=>t.id)).toEqual(scoreRediscovery(tracks,{seed:8,now,entity:"track"}).map(t=>t.id));
  });
  it("returns an empty plan for empty input", () => {
    expect(planTrackShuffle([],{seed:1})).toMatchObject({tracks:[],queuedCount:0,totalEligibleCount:0,remainingEligibleCount:0});
  });
});
