import { Icon } from "@/components/icons";
import { Brand } from "@/components/brand";

// The sign-in family (owner, 28 Dec 2026): the left side in Razorpay's manner (soft slanted light, one large headline at the foot with three short
// points), the form in Scaler's (centred title, sign-in companies first, then labelled fields). Our own blues and words. On a phone only the form shows.
export function AuthFrame({ title, sub, children, wide }: { title: string; sub?: string; children: React.ReactNode; wide?: boolean }) {
  return (
    <div className="flex min-h-dvh bg-white">
      <aside aria-hidden="true" className="auth-light relative hidden min-w-0 flex-1 flex-col justify-between p-12 pb-[88px] pt-14 lg:flex">
        <Brand h={26} className="text-[25px] text-[#0d1a4f]" />
        <div className="max-w-[640px]">
          <p className="auth-head w-fit bg-[linear-gradient(90deg,#0d1a4f_10%,#1a36a8_60%,#3f66ec)] bg-clip-text text-[32px] leading-[1.18] text-transparent xl:text-[36px]">Every enquiry followed,<br />till the day they join</p>
          <ul className="auth-head mt-6 flex flex-wrap gap-x-7 gap-y-2 text-[17px] text-[#152a80]">{["Every source", "Online applications", "Offers and seats"].map((t) => <li key={t} className="flex items-center gap-2"><Icon name="plus" size={13} className="text-[#3f66ec]" />{t}</li>)}</ul>
        </div>
      </aside>
      <main className={`relative flex w-full flex-col justify-center px-6 py-12 sm:px-[60px] lg:shadow-[-12px_0_40px_rgb(20_40_90/0.10)] ${wide ? "lg:w-[620px]" : "lg:w-[560px]"}`}>
        <div className="mx-auto w-full max-w-[440px]">
          <p className="mb-9 flex justify-center lg:hidden"><Brand h={22} className="text-[21px] text-[#0d1a4f]" /></p>
          <h1 className="auth-head text-center text-[28px] leading-[1.2] tracking-[-0.01em] text-[#12267f] sm:text-[32px]">{title}</h1>
          {sub && <p className="mt-2.5 text-center text-[14px] leading-6 text-cx-text-2">{sub}</p>}
          <div className="mt-8 space-y-5">{children}</div>
        </div>
      </main>
    </div>
  );
}
