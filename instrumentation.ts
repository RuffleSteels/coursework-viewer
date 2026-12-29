export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { expirePendingUploads } = await import("./app/lib/pending-uploads");
    const sweep = () => expirePendingUploads().catch((error) => {
      console.error("Could not clean up unfinished uploads", error);
    });
    await sweep();
    setInterval(sweep, 5 * 60 * 1000).unref();
  }
}
