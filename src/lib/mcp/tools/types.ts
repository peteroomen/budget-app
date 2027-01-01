import type { z } from 'zod'
import type { McpData } from '../data'

export interface ToolContext {
  data: McpData
  /** NZ calendar date of the request. */
  today: string
}

export interface ToolOutput {
  result: Record<string, unknown>
  /** Size of the main result list, for the audit log. */
  rows: number
  /** Structured filters only: never free text, figures or tokens (ADR 010). */
  logParams: Record<string, string | number | boolean | null>
}

export interface ToolDef<Shape extends z.ZodRawShape = z.ZodRawShape> {
  name: string
  title: string
  description: string
  inputSchema: Shape
  /** Changes something in Tide (ADR 013 and 014). Everything else is read-only. */
  writes?: true
  /** Replaces a value, rather than only adding one. */
  overwrites?: true
  run(args: z.infer<z.ZodObject<Shape>>, ctx: ToolContext): Promise<ToolOutput>
}

export function defineTool<Shape extends z.ZodRawShape>(def: ToolDef<Shape>): ToolDef<Shape> {
  return def
}
