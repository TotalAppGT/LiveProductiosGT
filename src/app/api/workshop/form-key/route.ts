import { NextRequest, NextResponse } from "next/server";
import { authenticateRequest, hasMinRole } from "@/lib/auth";
import { WORKSHOP_FORM_ENDPOINT, WORKSHOP_FORM_KEY } from "@/lib/workshop-form";

export async function GET(request: NextRequest) {
  try {
    const auth = authenticateRequest(request);
    if ("error" in auth) return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    if (!hasMinRole(auth.payload, "JEFE")) return NextResponse.json({ success: false, error: "No autorizado" }, { status: 403 });

    const origin = new URL(request.url).origin;
    return NextResponse.json({
      success: true,
      data: {
        key: WORKSHOP_FORM_KEY,
        endpoint: `${origin}${WORKSHOP_FORM_ENDPOINT}`,
      },
    });
  } catch (error) {
    console.error("workshop form-key GET:", error);
    return NextResponse.json({ success: false, error: "Error interno" }, { status: 500 });
  }
}
