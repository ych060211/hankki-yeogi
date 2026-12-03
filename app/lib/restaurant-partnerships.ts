import "server-only";

import { isCalendarDate, maxPartnerships, partnershipFields } from "../partnerships";
import { OperatorError } from "./operator";

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
}

function requiredText(value: unknown, { label, max }: { label: string; max: number }) {
  const text = typeof value === "string" ? value.trim() : "";
  if (!text || text.length > max || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(text)) {
    throw new OperatorError(400, `${label}을(를) 1~${max}자 이내의 텍스트로 입력해 주세요.`);
  }
  return text;
}

function validDate(value: unknown, label: string) {
  const date = typeof value === "string" ? value.trim() : "";
  if (isCalendarDate(date)) return date;
  throw new OperatorError(400, `${label}을(를) YYYY-MM-DD 형식의 유효한 날짜로 입력해 주세요.`);
}

export function parsePartnerships(value: unknown, update: boolean) {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.length > maxPartnerships) {
    throw new OperatorError(400, `제휴 정보는 배열로 최대 ${maxPartnerships}건까지 입력해 주세요.`);
  }

  const existingIds = new Set<string>();
  return value.map((entry: unknown) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      throw new OperatorError(400, "제휴 정보 형식을 확인해 주세요.");
    }
    const fields = entry as Record<string, unknown>;
    let id: string | null = null;
    if (fields.id !== undefined) {
      if (!update || !isUuid(fields.id)) throw new OperatorError(400, "제휴 ID를 확인해 주세요.");
      id = fields.id.toLowerCase();
      if (existingIds.has(id)) throw new OperatorError(400, "같은 제휴 ID가 중복되었어요.");
      existingIds.add(id);
    }

    const startsOn = validDate(fields.startsOn, "제휴 시작일");
    const endsOn = validDate(fields.endsOn, "제휴 종료일");
    if (endsOn < startsOn) throw new OperatorError(400, "제휴 종료일은 시작일보다 빠를 수 없어요.");

    return {
      id,
      organization_name: requiredText(fields.organizationName, partnershipFields.organizationName),
      benefit: requiredText(fields.benefit, partnershipFields.benefit),
      eligibility_conditions: requiredText(fields.eligibilityConditions, partnershipFields.eligibilityConditions),
      starts_on: startsOn,
      ends_on: endsOn,
    };
  });
}
