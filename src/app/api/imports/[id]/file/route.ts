import { NextResponse, type NextRequest } from "next/server";
import { getCurrentProfile } from "@/lib/auth/session";
import { getReportFileInfo } from "@/lib/queries/imports";
import { getReportFile } from "@/lib/storage";

export const dynamic = "force-dynamic";

/** Downloads the original provider file. Admins only (RLS on provider_reports also applies). */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const profile = await getCurrentProfile();
  if (!profile) return new NextResponse("Unauthorized", { status: 401 });
  if (profile.role !== "admin") return new NextResponse("Forbidden", { status: 403 });
  if (!/^[0-9a-f-]{36}$/.test(id)) return new NextResponse("Not found", { status: 404 });
  const info = await getReportFileInfo(profile.id, id);
  if (!info) return new NextResponse("Not found", { status: 404 });
  const data = await getReportFile(info.file_path);
  if (!data) return new NextResponse("File not available", { status: 404 });
  const ext = info.file_path.split(".").pop();
  return new NextResponse(Buffer.from(data), {
    headers: {
      "Content-Type": ext === "csv" ? "text/csv; charset=utf-8" : ext === "xls" ? "application/vnd.ms-excel" : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(info.original_filename)}`,
      "Cache-Control": "private, no-store",
    },
  });
}
