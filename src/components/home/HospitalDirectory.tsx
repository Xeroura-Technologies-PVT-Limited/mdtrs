import { createClient } from "@supabase/supabase-js";
import { SiteLink } from "@/components/site/SiteLink";

type Hospital = { id: string; name: string; city: string; accreditation: string | null };
const pageSize = 12;

async function readHospitals(page: number): Promise<Hospital[] | null> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return null;
  const client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
  const offset = (page - 1) * pageSize;
  const { data, error } = await client.from("hospital_directory").select("id,name,city,accreditation")
    .eq("published", true).order("name").order("id").range(offset, offset + pageSize)
    .abortSignal(AbortSignal.timeout(4000)).returns<Hospital[]>();
  if (error?.code === "PGRST103") return [];
  return error ? null : data;
}

export async function HospitalDirectory({ page, contactHref }: { page: number; contactHref: string }) {
  const entries = await readHospitals(page);
  return <div className="hospital-directory" id="hospital-directory">
    <h3>Hospital directory</h3>
    {entries?.length ? <>
      <ul className="hospital-list">
        {entries.slice(0, pageSize).map(hospital => <li key={hospital.id}>
          <strong>{hospital.name}</strong><span>{hospital.city}</span>
          {hospital.accreditation && <small>{hospital.accreditation}</small>}
        </li>)}
      </ul>
      {(page > 1 || entries.length > pageSize) && <nav className="hospital-pages" aria-label="Hospital directory pages">
        {page > 1 && <SiteLink href={`/hospitals?page=${page - 1}#hospital-directory`}>Previous page</SiteLink>}
        {entries.length > pageSize && <SiteLink href={`/hospitals?page=${page + 1}#hospital-directory`}>Next page</SiteLink>}
      </nav>}
    </> : <>
      <p>{entries === null ? "The hospital directory is currently unavailable." : page === 1
        ? "There are no published hospital profiles yet." : "There are no hospitals on this page."}</p>
      {entries !== null && page > 1 && <SiteLink href="/hospitals#hospital-directory">Return to the first page</SiteLink>}
    </>}
    <SiteLink className="hospital-contact" href={contactHref}>Ask the care team about hospital options</SiteLink>
  </div>;
}
