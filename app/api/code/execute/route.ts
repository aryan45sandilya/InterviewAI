export const dynamic = "force-dynamic";
import { auth } from "@clerk/nextjs/server";
import { NextRequest, NextResponse } from "next/server";
import { CodeExecutionSchema } from "@/types";
import { ZodError } from "zod";

const LANGUAGE_IDS: Record<string, number> = {
  javascript: 63,
  typescript: 74,
  python: 71,
  java: 62,
  cpp: 54,
  go: 60,
  rust: 73,
};

export async function POST(req: NextRequest) {
  try {
    const { userId } = await auth();
    if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const body = await req.json();
    const data = CodeExecutionSchema.parse(body);
    const rapidApiKey = process.env.RAPIDAPI_KEY;

    if (!rapidApiKey?.trim()) {
      return NextResponse.json(
        { error: "Code execution is temporarily unavailable. Please try again later." },
        { status: 503 }
      );
    }

    const signal = AbortSignal.timeout(15_000);
    try {
      const res = await fetch(
        "https://judge0-ce.p.rapidapi.com/submissions?base64_encoded=false&wait=true",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-RapidAPI-Host": "judge0-ce.p.rapidapi.com",
            "X-RapidAPI-Key": rapidApiKey.trim(),
          },
          body: JSON.stringify({
            source_code: data.code,
            language_id: LANGUAGE_IDS[data.language],
            stdin: "",
            cpu_time_limit: 2,
            wall_time_limit: 5,
            memory_limit: 128_000,
            max_file_size: 64,
            enable_network: false,
          }),
          signal,
          cache: "no-store",
        }
      );

      if (!res.ok) {
        return NextResponse.json(
          { error: "The code runner is temporarily unavailable. Please try again later." },
          { status: 502 }
        );
      }

      const result = await res.json();
      if (result.status?.id === 3) {
        return NextResponse.json({ output: result.stdout || "(no output)", time: result.time });
      }
      return NextResponse.json({
        error: result.stderr || result.compile_output || result.status?.description || "Execution failed",
      });
    } catch {
      const error = signal.aborted
        ? "The code runner timed out. Please try again."
        : "The code runner is temporarily unavailable. Please try again later.";
      return NextResponse.json({ error }, { status: signal.aborted ? 504 : 502 });
    }
  } catch (error) {
    if (error instanceof ZodError || error instanceof SyntaxError) {
      return NextResponse.json({ error: "Validation failed" }, { status: 400 });
    }
    console.error("[POST /api/code/execute]", error);
    return NextResponse.json({ error: "Execution failed" }, { status: 500 });
  }
}
