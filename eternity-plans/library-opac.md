# Library OPAC + e-library (build-later #5, CampusTwin)

## Competitor comparison (from public product pages and documentation, 7 Dec 2026)

- **Koha OPAC (global, open source):** the reference. Search with filters (type, language, library branch, availability), item page with each copy and its shelf, reserve with a queue, "my account" (loans, holds, fines, history), new arrivals, lists, optional public access, usage statistics. Heavy to host; no e-resource usage counts tied to NAAC.
- **SOUL 3.0 (INFLIBNET, India):** the college standard. Web OPAC, holds, circulation, plus INFLIBNET's e-resource portals (N-LIST). The catalogue is good; the e-library is a separate site members must find; reports follow NAAC/NIRF library formats.
- **e-Granthalaya (NIC, India):** free OPAC for government libraries, public search by title/author/subject/ISBN, member login for holds. Dated screens, no e-resource list, no usage counts.
- **Libsys (India):** full OPAC with reservation, new arrivals, SDI (alerts by subject), e-resource module with links and a "gateway to e-resources". Strong for universities, per-seat licence, separate login.
- **Cyborg / Camu library (India, competitors):** library inside the ERP: catalogue search, my books, reservation, fines; e-resources as a list of links in Camu. Little filtering, no public page, no usage report.
- **Follett Destiny (US schools):** the model for schools: simple search box, covers, "available now", reserve, "my account", lists. Public catalogue per school is a standard switch.

**Where we stand.** The catalogue, holds (with the family told when a copy is back) and a flat list of digital links already existed. What was missing against all six: real search and filters, an item page with copies and shelf, reserving for parents, e-resources that say how to reach them and who may see them, a public page, and use counts. What we do not copy: member alerts by subject (SDI), lists and reading challenges, covers (needs a cover image source), RFID self-service (Operations already has tags).

## Scope built

- Member catalogue (students, parents for schools, staff): search title/author/subject/publisher/ISBN, filters type/language/subject/available now, new arrivals, item page (details, where, each copy and when it is due back, never who has it), reserve and cancel (student for self, parent for the child), my loans and fines on the existing My books page.
- E-library: e-books, e-journals, databases (N-LIST, DELNET, NDLI), videos, virtual labs as links with subject, provider, access (open / campus network / login given by the library), audience (everyone / staff / one programme), an optional external file link. No upload.
- Public catalogue at `/opac` on the institution's own address: off until the library switches it on; catalogue and availability only; 20 titles a page, 100 pages at most, answers kept 30 seconds.
- Library desk (`/dashboard/library/desk`): reservation queue, e-resources, usage (monthly table, per e-resource, loans, borrowers, door visits, CSV for NAAC 4.2), public switch.
- Catalogue entry form and bulk upload gain subject, type, year, rack, summary.

## Left out (owner decides)

- Staff reserving books (holds and their notices are per student, as in Operations).
- Book cover images, lists, subject alerts, reading history analytics.
- The Operations library desk (apps/ops) does not link to the new desk; staff who work there open it from CampusTwin.
- Where an uploaded e-book file would be kept (owner decides storage); links only for now.
