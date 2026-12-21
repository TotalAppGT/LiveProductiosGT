import { NextRequest, NextResponse } from "next/server";
import { authenticateRequest } from "@/lib/auth";
import { askDeepSeek } from "@/lib/deepseek";
import { LUNA_SYSTEM_PROMPT, runLunaAgent } from "@/lib/ai-brain";
import { prisma } from "@/lib/prisma";
import { getLunaToolsContext } from "@/lib/luna-tools";
import type { DeepSeekMessage } from "@/lib/deepseek";

const BASE_SYSTEM_PROMPT = LUNA_SYSTEM_PROMPT;

export async function POST(request: NextRequest) {
  try {
    const auth = authenticateRequest(request);
    if ("error" in auth) {
      return NextResponse.json(
        { success: false, error: auth.error },
        { status: auth.status }
      );
    }

    const body = await request.json();

    // Support both formats: legacy { messages } and client { message, context, systemPrompt }
    let messages: DeepSeekMessage[];
    let context: any = null;

    if (body.messages && Array.isArray(body.messages)) {
      messages = body.messages.map((msg: any) => ({
        role: msg.role,
        content: msg.content,
      }));
    } else if (body.message) {
      context = body.context || null;
      const contextText = context
        ? `\n\nCONTEXTO DEL SISTEMA:\n- Usuario: ${context.user?.name || "Desconocido"} (${context.user?.role || "EMPLEADO"})\n- Tareas de hoy (${(context.todayTasks || []).length}): ${(context.todayTasks || []).map((t: any) => `${t.title} [${t.status}]${t.assignedTo ? " -> " + t.assignedTo : ""}`).join("; ") || "Ninguna"}\n- Próximos eventos (${(context.upcomingEvents || []).length}): ${(context.upcomingEvents || []).map((e: any) => `${e.name} (${e.date}) [${e.status}]`).join("; ") || "Ninguno"}\n${context.compliance ? `- Cumplimiento del equipo hoy: ${context.compliance.totalComplianceRate?.toFixed(0) || 0}%, ${context.compliance.activeUsers || 0} usuarios activos, ${context.compliance.inactiveUsers || 0} inactivos` : ""}`
        : "";

      const user = await prisma.user.findUnique({
        where: { id: auth.payload.userId },
        select: { id: true, name: true, role: true, position: true },
      });
      const history = Array.isArray(body.history)
        ? body.history.map((item: unknown) => String(item || "")).filter(Boolean).slice(-6)
        : [];
      const conversation: Array<{ role: "user" | "assistant"; content: string }> = [];
      if (Array.isArray(body.conversation)) {
        for (const item of body.conversation.slice(-10)) {
          const role = item?.role === "assistant" ? "assistant" : item?.role === "user" ? "user" : null;
          const content = typeof item?.content === "string" ? item.content.trim() : "";
          if (role && content) conversation.push({ role, content });
        }
      }
      if (!conversation.length) {
        for (const item of history) conversation.push({ role: "user", content: item });
      }

      if (user) {
        try {
          const agent = await runLunaAgent({
            user: { id: user.id, name: user.name, role: user.role, position: user.position },
            message: String(body.message || ""),
            channel: "ADMIN_CHAT",
            conversation,
            contextText,
          });
          if (agent.handled && agent.reply.trim()) {
            return NextResponse.json(
              {
                success: true,
                data: { reply: agent.reply, role: "assistant", tools: agent.tools },
              },
              { status: 200 }
            );
          }
        } catch (error) {
          console.error("Luna agent (admin chat) error:", error);
        }
      }

      let toolsContext = "";
      if (user) {
        try {
          const result = await getLunaToolsContext({
            user,
            message: String(body.message || ""),
            channel: "ADMIN_CHAT",
            history,
          });
          toolsContext = result.context;
        } catch (error) {
          console.error("Luna tools (admin chat) error:", error);
        }
      }
      const historyText = history.length
        ? "\n\nCONVERSACIÓN RECIENTE:\n" + history.map((item: string) => `Usuario: ${item}`).join("\n")
        : "";

      const systemPrompt = body.systemPrompt
        ? `${body.systemPrompt}\n\n---\n\n${BASE_SYSTEM_PROMPT}`
        : BASE_SYSTEM_PROMPT;
      const toolInstruction = toolsContext
        ? "\n\n--- DATOS REALES DEL SISTEMA (solo lectura) ---\n" +
          toolsContext +
          "\n\nUsa estos datos reales del sistema para responder con cifras y nombres exactos. Si la respuesta no está en estos datos, dilo con claridad; no inventes datos."
        : "";

      messages = [
        { role: "system", content: systemPrompt + contextText + historyText + toolInstruction },
        { role: "user", content: body.message },
      ];
    } else {
      return NextResponse.json(
        { success: false, error: "Se requiere 'messages' o 'message'" },
        { status: 400 }
      );
    }

    const response = await askDeepSeek(messages);

    return NextResponse.json(
      {
        success: true,
        data: {
          reply: response,
          role: "assistant",
        },
      },
      { status: 200 }
    );
  } catch (error) {
    console.error("Error en chat AI:", error);
    return NextResponse.json(
      { success: false, error: "Error interno del servidor" },
      { status: 500 }
    );
  }
}
