/**
 * Re-mounts on every navigation inside the app, so each screen glides in.
 */
export default function AppTemplate({ children }: { children: React.ReactNode }) {
  return <div className="fx-page">{children}</div>;
}
