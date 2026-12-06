import { randomBytes, randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SMTPServer } from 'smtp-server';
import { generate } from 'selfsigned';
import { invitationConfig, invitationConfigProblem, mailFailureCode, type InvitationMessage } from '../../apps/api/src/invitation-mail.js';
import { SmtpInvitationTransport } from '../../apps/api/src/smtp-invitation-transport.js';

const password = randomBytes(24).toString('hex');
const publicUrl = 'https://staff.fixture.example';
const message = (): InvitationMessage => ({
  invitationId: randomUUID(), deliveryMode: 'smtp', to: 'colleague@fixture.test',
  name: '<script>Example & colleague</script>',
  url: `${publicUrl}/accept-invitation?token=${randomBytes(32).toString('base64url')}`,
});
const env = (): NodeJS.ProcessEnv => ({
  INVITATION_TRANSPORT: 'smtp', INVITATION_ENCRYPTION_KEY: randomBytes(32).toString('base64'),
  INVITATION_LIVE_ENABLED: '1', SMTP_SENDER_VERIFIED: '1', APP_PUBLIC_URL: publicUrl,
  SMTP_USER: 'fixture', SMTP_PASSWORD: password, SMTP_FROM_ADDRESS: 'sender@fixture.test',
});
describe('SMTP invitation configuration', () => {
  it('fails closed without verified sender, explicit activation, credentials and HTTPS URL', () => {
    expect(invitationConfig({})).toBeUndefined();
    for (const key of ['INVITATION_LIVE_ENABLED','SMTP_SENDER_VERIFIED','SMTP_USER','SMTP_PASSWORD','SMTP_FROM_ADDRESS','APP_PUBLIC_URL','INVITATION_ENCRYPTION_KEY']) {
      const settings = env(); delete settings[key]; expect(invitationConfig(settings)).toBeUndefined();
    }
    for (const url of ['http://staff.fixture.example','https://localhost','https://127.0.0.1','https://staff.fixture.example/path','https://user:secret@staff.fixture.example/'])
      expect(invitationConfig({...env(),APP_PUBLIC_URL:url})).toBeUndefined();
    expect(invitationConfig({...env(),SMTP_PORT:'465'})).toBeUndefined();
    expect(invitationConfig({...env(),SMTP_FROM_ADDRESS:'Sender <bad@fixture.test>'})).toBeUndefined();
    const config=invitationConfig(env());expect(config?.transport.mode).toBe('smtp');expect(config?.worker).toBe(true);
  });
  it('names the setting that keeps email off, never its value', () => {
    expect(invitationConfigProblem(env())).toBeUndefined();
    expect(invitationConfigProblem({...env(),INVITATION_TRANSPORT:undefined})).toContain('INVITATION_TRANSPORT');
    expect(invitationConfigProblem({...env(),INVITATION_ENCRYPTION_KEY:'short'})).toContain('INVITATION_ENCRYPTION_KEY must be 32');
    expect(invitationConfigProblem({...env(),SMTP_SENDER_VERIFIED:'0'})).toContain('SMTP_SENDER_VERIFIED');
    expect(invitationConfigProblem({...env(),SMTP_FROM_ADDRESS:'Sender <bad@fixture.test>'})).toContain('SMTP_FROM_ADDRESS');
    expect(invitationConfigProblem({...env(),SMTP_HOST:'smtp://relay:587'})).toContain('SMTP_HOST');
    expect(invitationConfigProblem({...env(),SMTP_PORT:'465'})).toContain('SMTP_PORT');
    expect(invitationConfigProblem({...env(),SMTP_PORT:'2525'})).toBeUndefined();
    const problem=invitationConfigProblem({...env(),SMTP_USER:'',SMTP_FROM_ADDRESS:'not-an-email'})??'';
    expect(problem).toContain('SMTP_USER');expect(problem).not.toContain(password);expect(problem).not.toContain('not-an-email');
  });
  it('reduces a failed send to a code with no recipient, link or password', () => {
    expect(mailFailureCode(Object.assign(new Error('Greeting never received from colleague@fixture.test'),{code:'ETIMEDOUT'}))).toBe('ETIMEDOUT');
    expect(mailFailureCode(Object.assign(new Error(`535 bad ${password}`),{code:'EAUTH',responseCode:535}))).toBe('EAUTH (535)');
    expect(mailFailureCode(Object.assign(new Error('x'),{code:'colleague@fixture.test'}))).toBe('unknown');
    expect(mailFailureCode('boom')).toBe('unknown');
  });
  it('keeps isolated mode explicit and never enables live transport by default', () => {
    const config=invitationConfig({...env(),INVITATION_TRANSPORT:'isolated',APP_PUBLIC_URL:'http://127.0.0.1:3101/'});
    expect(config?.transport.mode).toBe('isolated');expect(config?.worker).toBe(false);
  });
});
describe('real SMTP exchange against loopback TLS fixtures only', () => {
  let cert: Awaited<ReturnType<typeof generate>>;
  const servers: SMTPServer[] = [];
  beforeAll(async () => { cert=await generate([{name:'commonName',value:'localhost'}],{algorithm:'sha256',keySize:2048,extensions:[{name:'basicConstraints',cA:true},{name:'subjectAltName',altNames:[{type:2,value:'localhost'},{type:7,ip:'127.0.0.1'}]}]}); });
  afterAll(async () => { for(const server of servers)await new Promise<void>(resolve=>server.close(()=>resolve())); });
  async function fixture(options:{noTls?:boolean;rejectRecipient?:boolean;trust?:boolean}={}) {
    const received:string[]=[],secure:boolean[]=[];
    const server=new SMTPServer({
      key:cert.private,cert:cert.cert,logger:false,authMethods:['PLAIN'],
      ...(options.noTls?{disabledCommands:['STARTTLS']}:{}),
      onAuth(auth,session,done){secure.push(session.secure);if(!session.secure||auth.username!=='fixture'||auth.password!==password)return done(new Error('Authentication denied'));done(null,{user:'fixture'});},
      onRcptTo(_address,_session,done){if(options.rejectRecipient){const error=Object.assign(new Error('Fixture rejected recipient'),{responseCode:550});done(error);}else done();},
      onData(stream,_session,done){let raw='';stream.on('data',data=>{raw+=data.toString();});stream.on('end',()=>{received.push(raw);done();});},
    });
    server.on('error',()=>{});servers.push(server);
    await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
    const port=(server.server.address() as AddressInfo).port;
    return {received,secure,transport:new SmtpInvitationTransport({host:'127.0.0.1',port,user:'fixture',password,from:'sender@fixture.test',publicUrl},options.trust===false?undefined:cert.cert)};
  }
  it('negotiates TLS, authenticates, sends both bodies and keeps the same message identity on retry',async()=>{
    const server=await fixture(),mail=message();await server.transport.verify();expect(server.received).toHaveLength(0);await server.transport.send(mail);await server.transport.send(mail);
    expect(server.secure).toEqual([true,true,true]);expect(server.received).toHaveLength(2);
    for(const raw of server.received){const decoded=raw.replace(/=\r?\n/g,'').replace(/=3D/g,'=');
      const headers=raw.split('\r\n\r\n')[0]!.replace(/\r?\n[ \t]+/g,' ');expect(headers.includes(`Message-ID: <dayari-invitation-${mail.invitationId}@fixture.test>`)).toBe(true);
      expect(decoded).toContain('Content-Type: text/plain');expect(decoded).toContain('Content-Type: text/html');
      expect(decoded.includes(mail.url)).toBe(true);expect(decoded).toContain('&lt;script&gt;Example &amp; colleague&lt;/script&gt;');
      expect(decoded).toContain('24 hours');expect(decoded).not.toContain(password);
    }
  });
  // Owner decision 27 Nov 2026: a new account's welcome email carries the assigned password and sign-in link.
  it('sends the welcome email with the assigned password and sign-in link over TLS, escaping the name',async()=>{
    const server=await fixture(),assigned='Start&<123>';
    await server.transport.sendWelcome({to:'colleague@fixture.test',name:'<b>New & starter</b>',password:assigned,signInUrl:`${publicUrl}/`});
    expect(server.received).toHaveLength(1);const decoded=server.received[0]!.replace(/=\r?\n/g,'').replace(/=3D/g,'=');
    expect(decoded).toContain('Subject: Your Dayari Inventory account');expect(decoded).toContain(`Password: ${assigned}`);expect(decoded).toContain('Start&amp;&lt;123&gt;');
    expect(decoded).toContain(`${publicUrl}/`);expect(decoded).toContain('&lt;b&gt;New &amp; starter&lt;/b&gt;');expect(decoded).toContain('choose your own password');expect(decoded).not.toContain(password);
  });
  it('will not send a welcome email with a foreign or deep sign-in link, or to a rejected recipient',async()=>{
    const server=await fixture();
    for(const signInUrl of ['https://foreign.fixture.example/',`${publicUrl}/accept-invitation`,`${publicUrl}/?next=x`])
      await expect(server.transport.sendWelcome({to:'colleague@fixture.test',name:'A',password:'x1y2z3',signInUrl})).rejects.toThrow('Invalid welcome');
    expect(server.received).toEqual([]);
    const rejecting=await fixture({rejectRecipient:true});
    await expect(rejecting.transport.sendWelcome({to:'colleague@fixture.test',name:'A',password:'x1y2z3',signInUrl:`${publicUrl}/`})).rejects.toThrow('Welcome email could not be accepted');
  });
  it('refuses plaintext downgrade before sending credentials',async()=>{
    const server=await fixture({noTls:true});await expect(server.transport.send(message())).rejects.toThrow('could not be accepted');expect(server.secure).toEqual([]);expect(server.received).toEqual([]);
  });
  it('refuses an untrusted TLS certificate',async()=>{
    const server=await fixture({trust:false});await expect(server.transport.send(message())).rejects.toThrow('could not be accepted');expect(server.secure).toEqual([]);expect(server.received).toEqual([]);
  });
  it('does not claim delivery after recipient rejection and sanitizes provider errors',async()=>{
    const server=await fixture({rejectRecipient:true}),mail=message();await expect(server.transport.send(mail)).rejects.toThrow('Invitation email could not be accepted by the mail server');expect(server.received).toEqual([]);
  });
  it('will not send an isolated payload or a foreign setup link',async()=>{
    const server=await fixture();await expect(server.transport.send({...message(),deliveryMode:'isolated'})).rejects.toThrow('Invalid invitation');await expect(server.transport.send({...message(),url:'https://foreign.fixture.example/accept-invitation?token='+randomBytes(32).toString('base64url')})).rejects.toThrow('Invalid invitation');expect(server.received).toEqual([]);
  });
});
