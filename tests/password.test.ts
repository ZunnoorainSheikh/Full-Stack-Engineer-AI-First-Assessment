import {describe,it,expect} from 'vitest';
import {hashPassword,verifyPassword} from '../src/server/password';
describe('password hashing',()=>{it('uses distinct salts and rejects incorrect passwords',async()=>{const a=await hashPassword('TestPassword123!'),b=await hashPassword('TestPassword123!');expect(a).not.toBe(b);expect(await verifyPassword('TestPassword123!',a)).toBe(true);expect(await verifyPassword('incorrect',a)).toBe(false);},15000);it('rejects malformed records',async()=>{expect(await verifyPassword('x','invalid')).toBe(false);});});
