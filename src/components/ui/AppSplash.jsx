// The same splash as the static one in index.html (same CSS classes, defined there), shown by AuthProvider while the
// account is restored. React replaces the static copy when it first renders, so without this the screen went blank
// between the two (mobile speed plan A2, 2026-12-05).
export default function AppSplash() {
  return (
    <div aria-busy="true" aria-label="Loading">
      <div className="jb-splash-bar"><div><img src="/brand/jailbreak-logo-144.webp" alt="" width="48" height="32" /></div></div>
      <div className="jb-splash-main">
        <div className="jb-splash-block" style={{ height: 224 }} />
        <div className="jb-splash-block" style={{ height: 20, width: '40%' }} />
        <div className="jb-splash-block" style={{ height: 96 }} />
      </div>
    </div>
  );
}
