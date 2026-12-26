import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

function isConfiguredSupabaseEnv(url?: string, key?: string): url is string {
  if (!url || !key) return false;
  if (url.includes("your-project-ref") || key.startsWith("<your-")) return false;
  return true;
}

export async function middleware(request: NextRequest) {
  // Public marketing landing page never requires Supabase session refresh
  if (request.nextUrl.pathname === "/") {
    return NextResponse.next({ request });
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

  // Allow local stub/demo mode when Supabase is unconfigured or using template placeholders
  if (!isConfiguredSupabaseEnv(url, key) || !key) {
    return NextResponse.next({ request });
  }

  let supabaseResponse = NextResponse.next({ request });
  const supabase = createServerClient(url, key, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(
        cookiesToSet: { name: string; value: string; options?: Record<string, unknown> }[],
        headers?: Record<string, string>
      ) {
        cookiesToSet.forEach(({ name, value }) =>
          request.cookies.set(name, value)
        );
        supabaseResponse = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) =>
          supabaseResponse.cookies.set(name, value, options)
        );
        if (headers) {
          Object.entries(headers).forEach(([k, v]) =>
            supabaseResponse.headers.set(k, v)
          );
        }
      },
    },
  });

  // Always use getClaims() to validate JWT signature against published keys,
  // but never crash routes when offline or when Supabase is unreachable.
  try {
    await supabase.auth.getClaims();
  } catch {
    // Allow graceful offline / local fallback
  }
  return supabaseResponse;
}

export const config = {
  // Node.js, not Edge: Vercel services (vercel.json) do not support Edge functions
  runtime: "nodejs",
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
