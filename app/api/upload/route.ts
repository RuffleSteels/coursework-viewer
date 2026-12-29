// The legacy server-side PDF converter cannot provide private uploads.
export function POST() {
  return Response.json({ error: "Use the encrypted school uploader." }, {status: 410});
}
