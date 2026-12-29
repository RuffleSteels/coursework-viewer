import { admin } from "@/app/lib/access";
import { listPresentations } from "@/app/lib/pdf-processor";

export async function GET() {
  const isAdmin = await admin();
  return Response.json(listPresentations().filter(p => isAdmin || p.isPublic)
    .map(({id,title,totalPages,createdAt}) => ({id,title,totalPages,createdAt})),
    {headers:{"Cache-Control":"private, no-store"}});
}
