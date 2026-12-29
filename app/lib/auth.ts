import { limited } from "./throttle";
import { getUserById, verifyUser } from "./accounts";
// app/lib/auth.ts
import { NextAuthOptions } from "next-auth";
import CredentialsProvider from "next-auth/providers/credentials";

const isProd = process.env.NODE_ENV === "production";
const basePath = process.env.NEXT_PUBLIC_BASE_PATH || "";

export const authOptions: NextAuthOptions = {
    useSecureCookies: isProd,
    providers: [
        CredentialsProvider({
            name: "Credentials",
            credentials: {
                username: { label: "Username", type: "text" },
                password: { label: "Password", type: "password" }
            },
            async authorize(credentials) {
                const rawUser = credentials?.username?.trim() || "";
                const password = credentials?.password || "";
                if (!rawUser || !password) return null;

                // Preserve existing admin login
                if (rawUser === "admin") {
                    if (limited("admin") || !process.env.ADMIN_PASSWORD) return null;
                    if (password === process.env.ADMIN_PASSWORD) {
                        return { id: "admin", name: "Admin", email: "admin@folium.com", role: "admin" };
                    }
                    return null;
                }

                // Standard user account login
                const key = "user:" + rawUser.toLowerCase();
                if (limited(key)) return null;
                const user = await verifyUser(rawUser, password);
                if (!user) return null;
                return {
                    id: user.id,
                    name: user.displayName,
                    email: user.username,
                    role: "user",
                };
            }
        })
    ],
    callbacks: {
        async redirect({ url, baseUrl }) {
            try {
                const target = new URL(url, baseUrl);
                if (target.origin === new URL(baseUrl).origin &&
                    (!basePath || target.pathname === basePath || target.pathname.startsWith(basePath + "/"))) return target.href;
            } catch { /* Fall back to the viewer home. */ }
            return new URL(basePath || "/", baseUrl).href;
        },

        async jwt({ token, user, trigger }) {
            if (user) {
                token.id = user.id;
                token.role = (user as {role?: string}).role;
                token.username = user.email || user.name;
            }
            if (trigger === "update" && typeof token.id === "string" && token.id !== "admin") {
                const fresh = await getUserById(token.id);
                if (fresh) {
                    token.name = fresh.displayName;
                    token.username = fresh.username;
                    token.email = fresh.email || fresh.username;
                }
            }
            return token;
        },

        async session({ session, token }) {
            if (session.user) {
                const u = session.user as {id?: unknown; role?: unknown; username?: unknown};
                u.id = token.id || token.sub;
                u.role = token.role;
                u.username = token.username;
            }
            return session;
        }
    },
    pages: {
        signIn: `${basePath}/auth/signin`,
    },
    session: {
        strategy: "jwt",
    },
    secret: process.env.NEXTAUTH_SECRET,
};
