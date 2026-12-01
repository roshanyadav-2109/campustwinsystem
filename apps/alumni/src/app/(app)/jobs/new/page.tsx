import Link from "next/link";
import { requireSetUp } from "@/lib/context";
import { PageHeader, Section, btnPrimary, btnGhost, inputCls, labelCls } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { postJob } from "../actions";

export const metadata = { title: "Post a job" };

export default async function NewJob() {
  const { memberId, isOffice } = await requireSetUp();
  return (
    <div className="max-w-2xl">
      <PageHeader title="Post a job" sub="Share an opening or offer a referral at your company."><Link href="/jobs" className={btnGhost}>Back to jobs</Link></PageHeader>
      <Section>
        {!memberId && !isOffice ? <p className="text-[14px] text-cx-text-2">Only verified alumni can post.</p> : (
          <ActionForm action={postJob} className="grid gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2"><label className={labelCls} htmlFor="title">Title</label><input id="title" name="title" required maxLength={160} className={inputCls} /></div>
            <div><label className={labelCls} htmlFor="company">Company</label><input id="company" name="company" required maxLength={120} className={inputCls} /></div>
            <div><label className={labelCls} htmlFor="location">Place</label><input id="location" name="location" maxLength={120} className={inputCls} /></div>
            <div><label className={labelCls} htmlFor="job_type">Type</label><select id="job_type" name="job_type" className={inputCls}><option value="job">Job</option><option value="internship">Internship</option><option value="referral_offer">I can refer people here</option></select></div>
            <div><label className={labelCls} htmlFor="remote">Work mode</label><select id="remote" name="remote" className={inputCls}><option value="onsite">On site</option><option value="hybrid">Hybrid</option><option value="remote">Remote</option></select></div>
            <div><label className={labelCls} htmlFor="industry">Industry</label><input id="industry" name="industry" maxLength={80} className={inputCls} /></div>
            <div><label className={labelCls} htmlFor="experience">Experience wanted</label><input id="experience" name="experience" maxLength={60} placeholder="Freshers, 2 to 4 years" className={inputCls} /></div>
            <div><label className={labelCls} htmlFor="apply_url">Apply link (https or mailto)</label><input id="apply_url" name="apply_url" maxLength={300} className={inputCls} /></div>
            <div><label className={labelCls} htmlFor="closes_on">Apply by</label><input id="closes_on" name="closes_on" type="date" className={inputCls} /></div>
            <div className="sm:col-span-2"><label className={labelCls} htmlFor="description">Details</label><textarea id="description" name="description" rows={5} maxLength={4000} className={inputCls} /></div>
            <div className="sm:col-span-2"><Submit className={btnPrimary} pending="Posting">Post</Submit><p className="mt-2 text-[12.5px] text-cx-muted">New posts are checked by the alumni office before they show to others.</p></div>
          </ActionForm>
        )}
      </Section>
    </div>
  );
}
