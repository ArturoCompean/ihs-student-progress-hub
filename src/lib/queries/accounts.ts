import "server-only";
import { withUser } from "@/lib/db";

export type AccessPerson = {
  profile_id: string | null; name: string; login: string | null; must_change_password: boolean | null; password_changed_at: string | null;
  is_active: boolean | null; relationship?: string;
};
export type StudentAccess = { student: AccessPerson; parents: AccessPerson[] };

/** Sign-in status of a student and of their linked parents (admin / coordinator; RLS decides). */
export async function getStudentAccess(userId: string, studentId: string): Promise<StudentAccess | null> {
  return withUser(userId, async (tx) => {
    const [s] = await tx<AccessPerson[]>`
      select s.profile_id, s.first_name || ' ' || s.last_name as name, case when p.id is null then null else s.student_code end as login,
             p.must_change_password, p.password_changed_at::text, p.is_active
      from students s left join profiles p on p.id = s.profile_id where s.id = ${studentId}`;
    if (!s) return null;
    const parents = await tx<AccessPerson[]>`
      select pa.profile_id, pa.first_name || ' ' || pa.last_name as name, case when p.id is null then null else pa.email end as login,
             p.must_change_password, p.password_changed_at::text, p.is_active, ps.relationship
      from parent_students ps join parents pa on pa.id = ps.parent_id left join profiles p on p.id = pa.profile_id
      where ps.student_id = ${studentId} order by pa.last_name, pa.first_name`;
    return { student: s, parents };
  });
}
