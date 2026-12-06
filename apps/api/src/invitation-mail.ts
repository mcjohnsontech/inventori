import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { SmtpInvitationTransport } from './smtp-invitation-transport.js';
export type InvitationMessage = {to:string;name:string;url:string;invitationId?:string;deliveryMode?:'isolated'|'smtp'};
/** Sent once when an Admin creates an account. The password is never stored or logged. */
export type WelcomeMessage = {to:string;name:string;password:string;signInUrl:string};
export interface InvitationTransport { readonly mode:'isolated'|'smtp'; send(message:InvitationMessage):Promise<void>; sendWelcome(message:WelcomeMessage):Promise<void> }
/** Test-only transport. It never delivers to external recipients. */
export class IsolatedInvitationTransport implements InvitationTransport {
 readonly mode='isolated' as const;
 readonly messages:InvitationMessage[]=[];
 async send(message:InvitationMessage){this.messages.push(message);if(this.messages.length>100)this.messages.shift();}
 readonly welcomes:WelcomeMessage[]=[];
 async sendWelcome(message:WelcomeMessage){this.welcomes.push(message);if(this.welcomes.length>100)this.welcomes.shift();}
}
export type InvitationConfig = {publicUrl:string;key:Buffer;transport:InvitationTransport;worker?:boolean};
/** Why email is off, naming the setting but never its value. Undefined when email is configured. */
export function invitationConfigProblem(env:NodeJS.ProcessEnv=process.env):string|undefined{return check(env).problem;}
export function invitationConfig(env:NodeJS.ProcessEnv=process.env):InvitationConfig|undefined{return check(env).config;}
function check(env:NodeJS.ProcessEnv):{config?:InvitationConfig;problem?:string}{
 const off=(problem:string)=>({problem});
 if(!['isolated','smtp'].includes(env.INVITATION_TRANSPORT??''))return off('INVITATION_TRANSPORT must be "smtp"');
 const encoded=env.INVITATION_ENCRYPTION_KEY,publicUrl=env.APP_PUBLIC_URL;
 if(!encoded)return off('INVITATION_ENCRYPTION_KEY is missing');
 if(!publicUrl)return off('APP_PUBLIC_URL is missing');
 const key=Buffer.from(encoded,'base64');if(key.length!==32||key.toString('base64')!==encoded)return off('INVITATION_ENCRYPTION_KEY must be 32 random bytes in base64 (44 characters ending in "="), with no spaces or quotes');
 try{const url=new URL(publicUrl);if(!['https:','http:'].includes(url.protocol)||url.username||url.password||url.search||url.hash||url.pathname!=='/')return off('APP_PUBLIC_URL must be a bare site address such as https://example.com/');}catch{return off('APP_PUBLIC_URL is not a valid address');}
 if(env.INVITATION_TRANSPORT==='isolated')return {config:{publicUrl,key,transport:new IsolatedInvitationTransport(),worker:env.INVITATION_WORKER==='1'}};
 const url=new URL(publicUrl);
 if(env.INVITATION_LIVE_ENABLED!=='1')return off('INVITATION_LIVE_ENABLED must be "1"');
 if(env.SMTP_SENDER_VERIFIED!=='1')return off('SMTP_SENDER_VERIFIED must be "1"');
 if(url.protocol!=='https:'||['localhost','127.0.0.1','[::1]','0.0.0.0'].includes(url.hostname))return off('APP_PUBLIC_URL must be a public https address');
 const settings=z.object({host:z.string().regex(/^[a-zA-Z0-9.-]+$/).max(253),user:z.string().min(1).max(320),password:z.string().min(1).max(1000),from:z.email().max(254)}).safeParse({host:env.SMTP_HOST??'smtp-relay.brevo.com',user:env.SMTP_USER,password:env.SMTP_PASSWORD,from:env.SMTP_FROM_ADDRESS});
 if(!settings.success){const names:Record<string,string>={host:'SMTP_HOST (a host name only, no "smtp://" or port)',user:'SMTP_USER',password:'SMTP_PASSWORD',from:'SMTP_FROM_ADDRESS (a plain address like name@example.com, no display name)'};const bad=[...new Set(settings.error.issues.map(i=>names[String(i.path[0])]))];return off(`Missing or invalid: ${bad.join(', ')}`);}
 // 2525 is Brevo's alternative STARTTLS port for hosts (such as Render free) that block 587. TLS stays mandatory.
 const port=env.SMTP_PORT??'587';if(port!=='587'&&port!=='2525')return off('SMTP_PORT must be "587" or "2525"');
 return {config:{publicUrl,key,transport:new SmtpInvitationTransport({...settings.data,port:Number(port),publicUrl}),worker:true}};
}
/** A short, secret-free reason for a failed send: only an SMTP error code such as ETIMEDOUT or EAUTH. */
export function mailFailureCode(error:unknown):string{
 const code=(error as {code?:unknown})?.code,response=(error as {responseCode?:unknown})?.responseCode;
 const name=typeof code==='string'&&/^E[A-Z]{2,20}$/.test(code)?code:'unknown';
 return typeof response==='number'&&Number.isInteger(response)&&response>=200&&response<600?`${name} (${response})`:name;
}
export function encryptInvitation(message:InvitationMessage,key:Buffer){
 const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv);
 const ciphertext=Buffer.concat([cipher.update(JSON.stringify(message),'utf8'),cipher.final()]);
 return Buffer.concat([iv,cipher.getAuthTag(),ciphertext]).toString('base64');
}
export function decryptInvitation(value:string,key:Buffer):InvitationMessage{
 const bytes=Buffer.from(value,'base64'),cipher=createDecipheriv('aes-256-gcm',key,bytes.subarray(0,12));
 cipher.setAuthTag(bytes.subarray(12,28));return JSON.parse(Buffer.concat([cipher.update(bytes.subarray(28)),cipher.final()]).toString('utf8'));
}
