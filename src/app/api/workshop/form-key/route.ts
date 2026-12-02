import { NextRequest, NextResponse } from "next/server";
import { authenticateRequest, hasMinRole } from "@/lib/auth";
import { WORKSHOP_FORM_ENDPOINT, WORKSHOP_FORM_KEY } from "@/lib/workshop-form";

export async function GET(request: NextRequest) {
  try {
    const auth = authenticateRequest(request);
    if ("error" in auth) return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    if (!hasMinRole(auth.payload, "JEFE")) return NextResponse.json({ success: false, error: "No autorizado" }, { status: 403 });

    const forwardedHost = request.headers.get("x-forwarded-host");
    const host = forwardedHost || request.headers.get("host") || new URL(request.url).host;
    const proto = request.headers.get("x-forwarded-proto") || "https";
    const origin = `${proto}://${host}`;
    return NextResponse.json({
      success: true,
      data: {
        key: WORKSHOP_FORM_KEY,
        endpoint: `${origin}${WORKSHOP_FORM_ENDPOINT}`,
        webAppUrl:
          "https://script.google.com/macros/s/AKfycbxrXRqECoDIpga6e6hnUJ5MNyys2PqSSpw1eiambDNH6xg-VrQhPa9dHHnYuIpgl0oMoA/exec",
      },
    });
  } catch (error) {
    console.error("workshop form-key GET:", error);
    return NextResponse.json({ success: false, error: "Error interno" }, { status: 500 });
  }
}
