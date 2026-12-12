import { redirect } from 'next/navigation';
import { currentUser } from '@/server/auth';
import LoginForm from '@/components/login-form';

export const dynamic = 'force-dynamic';

// Only the intentionally public synthetic fixture password may be displayed.
const PUBLIC_DEMO_PASSWORD = 'SupportDemo2026!';

export default async function Login() {
  if (await currentUser()) redirect('/console');
  const usesPublicDemoPassword = process.env.DEMO_PASSWORD === PUBLIC_DEMO_PASSWORD;

  return (
    <main className="login-shell">
      <section className="login-panel">
        <p className="eyebrow">SUPPORT OPERATIONS</p>
        <h1>Sign in</h1>
        <p className="muted">Access the support console or customer workspace.</p>
        <LoginForm />
        <aside className="demo" aria-label="Demo test accounts">
          <strong>Demo test accounts</strong>
          <p>Use these synthetic accounts to test the customer and reviewer workflows.</p>
          <p><strong>Customer 1:</strong> alex@example.test</p>
          <p><strong>Customer 2:</strong> sam@example.test</p>
          <p><strong>Reviewer 1:</strong> reviewer1@example.test</p>
          <p><strong>Reviewer 2:</strong> reviewer2@example.test</p>
          {usesPublicDemoPassword ? (
            <p><strong>Password (all four accounts):</strong> <code>{PUBLIC_DEMO_PASSWORD}</code></p>
          ) : (
            <p>All four accounts use the same password configured during seeding.</p>
          )}
          <p>For assessment testing only. All orders and payments are simulated.</p>
        </aside>
      </section>
    </main>
  );
}
