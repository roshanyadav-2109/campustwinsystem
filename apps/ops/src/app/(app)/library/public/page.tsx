/* eslint-disable @typescript-eslint/no-explicit-any */
import { libScope, LIB_TABS } from "@/lib/library/data";
import { SectionTabs, ReadOnlyNote } from "@/lib/library/ui";
import { PageHeader, Section, Empty, inputCls, labelCls, btnPrimary, btnGhost, linkCls, Status } from "@/components/ui";
import { ActionForm, Submit } from "@/components/action-form";
import { savePublicCatalogue } from "../online-actions";

export const metadata = { title: "Public catalogue" };
const BASE_DOMAIN = process.env.NEXT_PUBLIC_BASE_DOMAIN || "campustwin.org";

// The switch for the public, read-only catalogue (the page /opac of the institution in CampusTwin). Off until the library switches it on.
export default async function PublicCatalogue() {
  const s = await libScope({});
  const wide = s.ctx.readAreas.includes("library");
  const { data } = wide ? await s.ldb.schema("ops").from("library_opac_setting").select("public_enabled, public_intro").maybeSingle() : { data: null };
  const on = (data as any)?.public_enabled === true; const intro = String((data as any)?.public_intro ?? "");
  const address = `https://${s.ctx.school.slug}${process.env.NEXT_PUBLIC_HOST_SUFFIX || ""}.${BASE_DOMAIN}/opac`;
  return (
    <>
      <PageHeader title="Public catalogue" sub="An optional page for anyone, with no sign-in: the catalogue and whether a copy is in." />
      <SectionTabs items={LIB_TABS} at="/library/public" qs="" />
      <ReadOnlyNote show={s.ctx.readOnly || !s.isHead} what="this setting" />
      {!wide ? <Section><Empty>The public catalogue is managed by the library head and the office.</Empty></Section> : (
        <Section title="Public catalogue" right={<Status tone={on ? "ok" : "off"}>{on ? "On" : "Off"}</Status>}>
          <div className="flex max-w-[640px] flex-col gap-4">
            <p className="text-[13.5px] text-cx-text-2">It shows the titles, where they are shelved and whether a copy is in. It never shows who has a book, and it needs no login.</p>
            {on && <p className="text-[13.5px] text-cx-text-2">Share this address: <a href={address} target="_blank" rel="noopener noreferrer" className={linkCls}>{address}</a></p>}
            {s.isHead && (
              <>
                <ActionForm action={savePublicCatalogue} className="space-y-3">
                  <input type="hidden" name="enabled" value="1" />
                  <div><label className={labelCls} htmlFor="po-i">A line shown above the search, optional</label>
                    <textarea id="po-i" name="intro" rows={2} maxLength={400} defaultValue={intro} placeholder="For example the library timings" className={inputCls} /></div>
                  <Submit className={btnPrimary}>{on ? "Save the line" : "Switch on"}</Submit>
                </ActionForm>
                {on && (
                  <ActionForm action={savePublicCatalogue}>
                    <input type="hidden" name="enabled" value="0" />
                    <input type="hidden" name="intro" value={intro} />
                    <Submit className={btnGhost}>Switch off</Submit>
                  </ActionForm>
                )}
              </>
            )}
          </div>
        </Section>
      )}
    </>
  );
}
