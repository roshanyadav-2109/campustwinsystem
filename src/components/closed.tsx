// Shown when an institution's account has been closed (0930): on its public sign-in page and inside the signed-in shell.
// The account's main admin may still sign in: they see this notice with Restore and the downloads (children).
export function Closed({ name, archived, adminSignIn, children }: { name?: string; archived?: boolean; adminSignIn?: boolean; children?: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center bg-paper px-6 py-10 text-center">
      <h1 className="text-[22px] font-semibold text-ink-900">This institution&apos;s account is closed</h1>
      <p className="mt-2 max-w-md text-[15px] text-ink-500">
        {name ? `${name} no longer uses this portal.` : "This portal is no longer in use."}{" "}
        {archived ? "Its records have been archived." : "Please contact the institution's office for your records."}
      </p>
      {adminSignIn && !children && (
        <a href="/login?admin=1" className="mt-4 text-[13px] text-[#0b57d0] hover:underline">Main admin sign in</a>
      )}
      {children && <div className="mt-8 w-full max-w-3xl text-left">{children}</div>}
    </div>
  );
}
