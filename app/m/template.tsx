// A template remounts on every navigation, so this CSS-only class gives a soft
// route-enter transition with zero JS (nothing waits on hydration). Opacity only:
// sliding the page would open a light gap above the dark header panel.
export default function MemberTemplate({ children }: Readonly<{ children: React.ReactNode }>) {
  return <div className="animate-page-in">{children}</div>
}
