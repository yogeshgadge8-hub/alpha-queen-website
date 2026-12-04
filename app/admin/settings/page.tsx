import { requireAdmin } from "@/db/admin-auth";
import PasswordField from "../password-field";

export const dynamic = "force-dynamic";

export default async function AdminSettingsPage({ searchParams }: { searchParams: Promise<{ error?: string; emailTest?: string }> }) {
  const admin = await requireAdmin("/admin/settings");
  const query = await searchParams;
  return <main className="admin-auth-page"><section className="admin-auth-card"><a className="orders-logo" href="/admin/orders">ALPHA QUEEN<span>admin settings</span></a><small>ACCOUNT SECURITY</small><h1>Change password</h1><p>Logged in as <b>{admin.username}</b>. Password बदलल्यावर सर्व sessions logout होतील.</p>{query.error && <div className="form-error">{query.error}</div>}<form action="/api/admin/change-password" method="post"><label><span>Current password</span><PasswordField name="currentPassword" autoComplete="current-password" required /></label><label><span>New password (minimum 12 characters)</span><PasswordField name="newPassword" minLength={12} autoComplete="new-password" required /></label><label><span>Confirm new password</span><PasswordField name="confirmPassword" minLength={12} autoComplete="new-password" required /></label><button className="primary">Change password →</button></form><h2>Order email</h2>{query.emailTest === "accepted" && <p role="status">Test email accepted by the mail server. Check care@alphaqueenofficial.com.</p>}{query.emailTest === "failed" && <p role="status">Test email failed. Check the mailbox settings.</p>}{query.emailTest === "wait" && <p role="status">Wait one minute before trying again.</p>}<form action="/api/admin/order-email-test" method="post"><button className="primary">Send test to care@alphaqueenofficial.com</button></form><a className="auth-back" href="/admin/orders">← Back to order desk</a></section></main>;
}
