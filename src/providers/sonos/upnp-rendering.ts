import { field, postSonosSoap, readSoapResponse, type SonosFetch } from "./upnp-soap";
import { isValidSpeakerIPv4, type Result } from "./upnp-read-probe";

export interface RenderingOptions { fetchFn?: SonosFetch; timeoutMs?: number }
const service="urn:schemas-upnp-org:service:RenderingControl:1";
const groupService="urn:schemas-upnp-org:service:GroupRenderingControl:1";
function endpoint(group:boolean) { const s=group?groupService:service; return {service:s,path:group?"/MediaRenderer/GroupRenderingControl/Control":"/MediaRenderer/RenderingControl/Control"}; }
async function request(host:string,group:boolean,action:string,args:Record<string,string>,options:RenderingOptions):Promise<string>{
 const e=endpoint(group);return postSonosSoap(host,e.path,e.service,action,group?args:{InstanceID:"0",...args},options.fetchFn??fetch,options.timeoutMs);
}
async function read(host:string,group:boolean,action:string,fieldName:string,args:Record<string,string>,options:RenderingOptions):Promise<Result<number>>{
 if(!isValidSpeakerIPv4(host))return {success:false,error:"Enter a valid speaker IPv4 address."};
 try {const e=endpoint(group),r=readSoapResponse(await request(host,group,action,args,options),e.service,action),n=Number(field(r,fieldName));if(!Number.isInteger(n)||n<0)throw new Error(`Sonos returned invalid ${fieldName}.`);return {success:true,data:n};}
 catch(error){return {success:false,error:error instanceof Error?error.message:"Sonos rendering read failed."};}
}
async function write(host:string,group:boolean,action:string,args:Record<string,string>,options:RenderingOptions):Promise<Result<void>>{
 if(!isValidSpeakerIPv4(host))return {success:false,error:"Enter a valid speaker IPv4 address."};
 try{await request(host,group,action,args,options);return {success:true,data:undefined};}catch(error){return {success:false,error:error instanceof Error?error.message:"Sonos rendering update failed."};}
}
const channel={Channel:"Master"};
export const getSonosVolume=(host:string,options:RenderingOptions={})=>read(host,false,"GetVolume","CurrentVolume",{...channel},options);
export const setSonosVolume=(host:string,volume:number,options:RenderingOptions={})=>write(host,false,"SetVolume",{...channel,DesiredVolume:String(Math.max(0,Math.min(100,Math.trunc(volume))))},options);
export async function getSonosMute(host:string,options:RenderingOptions={}):Promise<Result<boolean>>{const r=await read(host,false,"GetMute","CurrentMute",channel,options);return r.success?{success:true,data:r.data!==0}:r;}
export const setSonosMute=(host:string,muted:boolean,options:RenderingOptions={})=>write(host,false,"SetMute",{...channel,DesiredMute:muted?"1":"0"},options);
export const getSonosGroupVolume=(host:string,options:RenderingOptions={})=>read(host,true,"GetGroupVolume","CurrentVolume",{},options);
export const setSonosGroupVolume=(host:string,volume:number,options:RenderingOptions={})=>write(host,true,"SetGroupVolume",{DesiredVolume:String(Math.max(0,Math.min(100,Math.trunc(volume))))},options);
export async function getSonosGroupMute(host:string,options:RenderingOptions={}):Promise<Result<boolean>>{const r=await read(host,true,"GetGroupMute","CurrentMute",{},options);return r.success?{success:true,data:r.data!==0}:r;}
export const setSonosGroupMute=(host:string,muted:boolean,options:RenderingOptions={})=>write(host,true,"SetGroupMute",{DesiredMute:muted?"1":"0"},options);
