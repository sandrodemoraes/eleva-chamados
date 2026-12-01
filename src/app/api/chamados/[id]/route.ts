import { requireAcesso } from "../../../../lib/acesso";
import { sql } from "../../../../lib/db";
import { rateLimit } from "../../../../lib/rate-limit";
import type {
  Chamado,
  ChamadoEdit,
  ChamadoStatus,
  Urgencia,
} from "../../../../lib/types";

export const dynamic = "force-dynamic";

const STATUSES: ChamadoStatus[] = [
  "aberto",
  "em_andamento",
  "aguardando_nota",
  "nota_feita",
  "concluido",
  "cancelado",
];

function asDecimal(
  value: unknown,
  max: number,
): number | null | undefined | "invalid" {
  if (value === undefined) return undefined;
  if (value === null || value === "") return null;
  const n =
    typeof value === "number"
      ? value
      : typeof value === "string"
        ? Number(value)
        : NaN;
  if (!Number.isFinite(n) || n < 0 || n > max) return "invalid";
  return Math.round(n * 100) / 100;
}

function asValoresHora(
  value: unknown,
): Record<string, number | null> | undefined | "invalid" {
  if (value === undefined) return undefined;
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return "invalid";
  }
  const out: Record<string, number | null> = {};
  for (const [nome, bruto] of Object.entries(value).slice(0, 12)) {
    if (nome.length > 120) return "invalid";
    const n = asDecimal(bruto, 1_000_000);
    if (n === "invalid" || n === undefined) return "invalid";
    out[nome] = n;
  }
  return out;
}

function asString(value: unknown, max: number): string | undefined {
  if (typeof value !== "string") return undefined;
  return value.trim().slice(0, max);
}

function asUrgencia(value: unknown): Urgencia | undefined {
  if (value === "baixa" || value === "alta" || value === "normal") return value;
  return undefined;
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const identity = await requireAcesso(request);
  if (identity instanceof Response) return identity;

  const { id } = await context.params;
  if (!id || id.length > 80) {
    return Response.json({ error: "id inválido" }, { status: 400 });
  }

  let body: ChamadoEdit;
  try {
    body = (await request.json()) as ChamadoEdit;
  } catch {
    return Response.json({ error: "JSON inválido" }, { status: 400 });
  }

  const sets: string[] = [];
  const params: unknown[] = [];
  let i = 1;

  const add = (col: string, value: unknown) => {
    sets.push(`${col} = $${i}`);
    params.push(value);
    i += 1;
  };

  const cliente = asString(body.cliente, 120);
  if (cliente !== undefined) add("cliente", cliente);

  const quem = asString(body.quem_chamou, 120);
  if (quem !== undefined) add("quem_chamou", quem);
  const defeito = asString(body.defeito, 2000);
  if (defeito !== undefined) add("defeito", defeito);
  const descricaoServico = asString(body.descricao_servico, 4000);
  if (descricaoServico !== undefined) add("descricao_servico", descricaoServico);

  const telefone = asString(body.telefone, 40);
  if (telefone !== undefined) add("telefone", telefone);

  const endereco = asString(body.endereco, 200);
  if (endereco !== undefined) add("endereco", endereco);

  const servico = asString(body.servico, 80);
  if (servico !== undefined) add("servico", servico || "Outro");

  const urgencia = asUrgencia(body.urgencia);
  if (urgencia !== undefined) add("urgencia", urgencia);

  const descricao = asString(body.descricao, 4000);
  if (descricao !== undefined) add("descricao", descricao);

  const transcricao = asString(body.transcricao, 4000);
  if (transcricao !== undefined) add("transcricao", transcricao);

  const funcionarios = asString(body.funcionarios, 300);
  if (funcionarios !== undefined) add("funcionarios", funcionarios);

  const horario = asString(body.horario, 80);
  if (horario !== undefined) add("horario", horario);
  const inicio = asString(body.inicio, 40);
  if (inicio !== undefined) add("inicio", inicio);
  const termino = asString(body.termino, 40);
  if (termino !== undefined) add("termino", termino);

  const horas = asDecimal(body.horas_extra, 999);
  if (horas === "invalid") {
    return Response.json({ error: "Horas inválidas" }, { status: 400 });
  }
  if (horas !== undefined) add("horas_extra", horas);

  const valores = asValoresHora(body.valores_hora);
  if (valores === "invalid") {
    return Response.json({ error: "Valor das horas inválido" }, { status: 400 });
  }
  if (valores !== undefined) add("valores_hora", JSON.stringify(valores));

  if (typeof body.deslocamento === "boolean") {
    add("deslocamento", body.deslocamento);
    if (!body.deslocamento) {
      add("deslocamento_km", null);
      add("deslocamento_valor", null);
    }
  }
  if (body.deslocamento !== false) {
    const km = asDecimal(body.deslocamento_km, 5000);
    if (km === "invalid") {
      return Response.json({ error: "Km inválido" }, { status: 400 });
    }
    if (km !== undefined) add("deslocamento_km", km);
    const deslocValor = asDecimal(body.deslocamento_valor, 1_000_000);
    if (deslocValor === "invalid") {
      return Response.json({ error: "Valor do deslocamento inválido" }, { status: 400 });
    }
    if (deslocValor !== undefined) add("deslocamento_valor", deslocValor);
  }

  if (typeof body.marcado === "boolean") add("marcado", body.marcado);

  if (body.checklist !== undefined) {
    const c = body.checklist;
    if (typeof c !== "object" || c === null || Array.isArray(c)) {
      return Response.json({ error: "checklist inválido" }, { status: 400 });
    }
    const entries = Object.entries(c)
      .filter(([k, v]) => typeof v === "boolean" && k.length <= 160)
      .slice(0, 60);
    add("checklist", JSON.stringify(Object.fromEntries(entries)));
  }

  if (body.status !== undefined) {
    if (!STATUSES.includes(body.status)) {
      return Response.json({ error: "status inválido" }, { status: 400 });
    }
    add("status", body.status);
  }

  if (sets.length === 0) {
    return Response.json({ error: "nada para atualizar" }, { status: 400 });
  }

  sets.push("atualizado_em = now()");
  params.push(id);

  const updated = await sql<Chamado>(
    `update chamados set ${sets.join(", ")} where id = $${i} returning *`,
    params,
  );

  if (updated.length === 0) {
    return Response.json({ error: "não encontrado" }, { status: 404 });
  }

  return Response.json(
    { chamado: updated[0] },
    { headers: { "cache-control": "private, no-store" } },
  );
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const identity = await requireAcesso(request);
  if (identity instanceof Response) return identity;
  if (!(await rateLimit(`excluir:${identity.sub}`, 20, 60_000))) {
    return Response.json({ error: "Muitas exclusões. Aguarde um minuto." }, { status: 429 });
  }

  const { id } = await context.params;
  if (!id || id.length > 80) {
    return Response.json({ error: "id inválido" }, { status: 400 });
  }

  const removed = await sql<{ id: string }>(
    `delete from chamados where id = $1 returning id`,
    [id],
  );
  if (removed.length === 0) {
    return Response.json({ error: "não encontrado" }, { status: 404 });
  }

  return new Response(null, {
    status: 204,
    headers: { "cache-control": "private, no-store" },
  });
}
