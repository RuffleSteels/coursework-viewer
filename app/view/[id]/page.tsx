import {PrivateDeck} from "@/app/components/PrivateDeck";
import {VellumWordmark} from "@/app/components/VellumMark";
import { notFound, redirect } from "next/navigation";
import type { Metadata } from "next";
import { SlideViewer } from "@/app/components/SlideViewer";
import { getPresentationMeta } from "@/app/lib/pdf-processor";
import { Suspense } from "react";
import { getServerSession } from "next-auth/next";
import { authOptions } from "@/app/lib/auth";
import {shared} from "@/app/lib/access";

interface Props {
    params: Promise<{ id: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
    const { id } = await params;
    if(id==="private")return {title:"Vellum"};
    const meta = getPresentationMeta(id);
    if (!meta?.isPublic) return { title: "Not Found" };
    return {
        title: `${meta.title} — Vellum`,
        openGraph: {
            title: meta.title,
            images: [`${process.env.NEXT_PUBLIC_BASE_PATH}/media/${id}/thumb-0001.webp?v=2`],
        },
    };
}

export default async function ViewPage({ params }: Props) {
    const { id } = await params;
    if(id==="private")return <PrivateDeck/>;
    const meta = getPresentationMeta(id);

    if (!meta) notFound();

    // Pass authOptions here so it knows how to decode the token/role
    const session = await getServerSession(authOptions);
    const isAdmin = (session?.user as {role?: string} | undefined)?.role === 'admin';

    // If it's not public and not admin, redirect to sign in
    if (!meta.isPublic && !isAdmin) {
        redirect(`${process.env.NEXT_PUBLIC_BASE_PATH || ""}/auth/signin?callbackUrl=${process.env.NEXT_PUBLIC_BASE_PATH || ""}/view/` + id);
    }

    // Note: If meta.isPublic is true, we show the SlideViewer.
    // The SlideViewer itself now handles the password gate if the user isn't an admin.

    return (
        <Suspense fallback={<div className="editor-loading"><div className="spinner" />Loading viewer…</div>}>
            {
                isAdmin ? <header className="editor-topbar">
                    <a href={`${process.env.NEXT_PUBLIC_BASE_PATH}/`} className="nav-logo"><VellumWordmark size={18} /></a>
                    <span className="editor-title">{meta.title}</span>
                    <a className={'editor-title'} style={{
                        width: '100%',
                        textAlign:'right'
                    }} href={`${process.env.NEXT_PUBLIC_BASE_PATH || ""}/api/auth/signout`}>Sign Out</a>
                </header> : null
            }

            <SlideViewer
                initialAccess={isAdmin || await shared(meta)}
                presentationId={id}
                totalPages={meta.totalPages}
                aspectRatio={meta.aspectRatio}
                title={meta.title}
                isPublic={meta.isPublic}
            />
        </Suspense>
    );
}
