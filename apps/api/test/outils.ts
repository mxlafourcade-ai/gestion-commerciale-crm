import ExcelJS from "exceljs";
import { COLONNES } from "../src/domain/importClients.js";

export async function classeur(lignes: Record<string, string | number | null>[], entetes: string[] = Object.values(COLONNES)) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Clients");
  ws.addRow(entetes);
  for (const l of lignes) ws.addRow(entetes.map((e) => l[e] ?? null));
  return Buffer.from(await wb.xlsx.writeBuffer());
}
