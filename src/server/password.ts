import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
function derive(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve,reject)=>scrypt(password,salt,64,{N:32768,r:8,p:1,maxmem:64*1024*1024},(err,key)=>err?reject(err):resolve(key)));
}
export async function hashPassword(password: string) {
  const salt=randomBytes(16); const key=await derive(password,salt);
  return `scrypt$${salt.toString('hex')}$${key.toString('hex')}`;
}
export async function verifyPassword(password: string, hash: string) {
  const [type,salt,key,...rest]=hash.split('$');
  if(type!=='scrypt'||rest.length||!salt||!key||!/^[0-9a-f]{32}$/.test(salt)||!/^[0-9a-f]{128}$/.test(key)) return false;
  return timingSafeEqual(await derive(password,Buffer.from(salt,'hex')),Buffer.from(key,'hex'));
}
