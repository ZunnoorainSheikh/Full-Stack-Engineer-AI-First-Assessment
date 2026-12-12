import {redirect} from 'next/navigation';
import {currentUser} from '@/server/auth';
import LoginForm from '@/components/login-form';
export const dynamic='force-dynamic';
export default async function Login(){if(await currentUser())redirect('/console');return <main className="login-shell"><section className="login-panel"><p className="eyebrow">SUPPORT OPERATIONS</p><h1>Sign in</h1><p className="muted">Access the support console or customer workspace.</p><LoginForm/><aside className="demo"><strong>Synthetic demo accounts</strong><p>Customer: alex@example.test</p><p>Second customer: sam@example.test</p><p>Reviewers: reviewer1@example.test, reviewer2@example.test</p><p>Use the DEMO_PASSWORD configured during seeding.</p></aside></section></main>;}
