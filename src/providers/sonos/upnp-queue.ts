import { children, field, postSonosSoap, readSoapResponse, type SonosFetch, xmlRoot } from "./upnp-soap";
import type { Element } from "@xmldom/xmldom";
import { isValidSpeakerIPv4, type Result } from "./upnp-read-probe";

export interface QueueOptions { fetchFn?: SonosFetch; timeoutMs?: number }
export interface SonosQueueItem { id: string; index: number; title: string; artist: string; album: string; uri: string; artworkUri: string; durationSec: number }
export interface SonosQueuePage { items: SonosQueueItem[]; totalMatches: number; updateId: string }
const cd = "urn:schemas-upnp-org:service:ContentDirectory:1";
const av = "urn:schemas-upnp-org:service:AVTransport:1";
const didl = "urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/";
function call(host: string, service: string, action: string, args: Record<string,string>, options: QueueOptions) {
  const path = service === cd ? "/MediaServer/ContentDirectory/Control" : "/MediaRenderer/AVTransport/Control";
  return postSonosSoap(host, path, service, action, service === av ? { InstanceID: "0", ...args } : args, options.fetchFn ?? fetch, options.timeoutMs);
}
async function write(host: string, action: string, args: Record<string,string>, options: QueueOptions): Promise<Result<void>> {
  if (!isValidSpeakerIPv4(host)) return { success:false,error:"Enter a valid speaker IPv4 address." };
  try { await call(host,av,action,args,options); return {success:true,data:undefined}; }
  catch (e) { return {success:false,error:e instanceof Error?e.message:`Sonos ${action} failed.`}; }
}
const req = (el: Element, name: string) => field(el,name) ?? "";
function parseDuration(value: string): number {
  const m = value.match(/^(\d+):([0-5]\d):([0-5]\d)$/);
  return m ? Number(m[1])*3600+Number(m[2])*60+Number(m[3]) : 0;
}
export async function browseSonosQueue(host: string, options: QueueOptions & { startingIndex?: number; requestedCount?: number } = {}): Promise<Result<SonosQueuePage>> {
  if (!isValidSpeakerIPv4(host)) return {success:false,error:"Enter a valid speaker IPv4 address."};
  try {
    const xml = await call(host,cd,"Browse",{ObjectID:"Q:0",BrowseFlag:"BrowseDirectChildren",Filter:"*",StartingIndex:String(options.startingIndex??0),RequestedCount:String(options.requestedCount??100),SortCriteria:""},options);
    const response = readSoapResponse(xml,cd,"Browse");
    const result = req(response,"Result");
    const totalMatches = Number(req(response,"TotalMatches"));
    if (!result.trim() && totalMatches === 0) return {success:true,data:{items:[],totalMatches,updateId:req(response,"UpdateID")}};
    const root = xmlRoot(result);
    if (root.localName !== "DIDL-Lite" || root.namespaceURI !== didl) throw new Error("Sonos did not return DIDL-Lite metadata.");
    const items = children(root).map((el,i) => {
      const get = (n:string) => children(el).find(c=>c.localName===n)?.textContent?.trim() ?? "";
      const res = children(el).find(c=>c.localName==="res");
      return {id:el.getAttribute("id")??"",index:(options.startingIndex??0)+i+1,title:get("title"),artist:get("creator")||get("artist"),album:get("album"),uri:res?.textContent?.trim()??"",artworkUri:get("albumArtURI"),durationSec:parseDuration(res?.getAttribute("duration")??"")};
    });
    return {success:true,data:{items,totalMatches,updateId:req(response,"UpdateID")}};
  } catch(e) { return {success:false,error:e instanceof Error?e.message:"Sonos queue browse failed."}; }
}
export function addSonosUriToQueue(host:string,item:{uri:string; metadata?:string; desiredFirstTrackNumber?:number; enqueueAsNext?:boolean},options:QueueOptions={}):Promise<Result<{firstTrackNumberEnqueued:number;newQueueLength:number}>> {
  if (!isValidSpeakerIPv4(host)) return Promise.resolve({success:false,error:"Enter a valid speaker IPv4 address."});
  return call(host,av,"AddURIToQueue",{EnqueuedURI:item.uri,EnqueuedURIMetaData:item.metadata??"",DesiredFirstTrackNumberEnqueued:String(item.desiredFirstTrackNumber??0),EnqueueAsNext:item.enqueueAsNext?"1":"0"},options).then(xml=>{const r=readSoapResponse(xml,av,"AddURIToQueue");return {success:true as const,data:{firstTrackNumberEnqueued:Number(req(r,"FirstTrackNumberEnqueued")),newQueueLength:Number(req(r,"NewQueueLength"))}}},e=>({success:false as const,error:e instanceof Error?e.message:"Sonos queue add failed."}));
}
export const removeSonosQueueItem=(host:string,objectId:string,updateId?:string,options:QueueOptions={})=>write(host,"RemoveTrackFromQueue",{ObjectID:objectId,UpdateID:updateId??"0"},options);
export const reorderSonosQueueItem=(host:string,startingIndex:number,numberOfTracks:number,insertBefore:number,updateId?:string,options:QueueOptions={})=>write(host,"ReorderTracksInQueue",{StartingIndex:String(startingIndex),NumberOfTracks:String(numberOfTracks),InsertBefore:String(insertBefore),UpdateID:updateId??"0"},options);
export const clearSonosQueue=(host:string,options:QueueOptions={})=>write(host,"RemoveAllTracksFromQueue",{},options);
