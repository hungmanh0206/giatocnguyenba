import type { Member } from '@/lib/family';
import type { AIChatRequest, AIResolvedContext } from '../types';
import { buildCalendarContext } from './build-calendar-context';
import { buildGeneralContext } from './build-general-context';
import { buildGenealogyContext } from './build-genealogy-context';
import { buildHoroscopeContext } from './build-horoscope-context';
import { loadFamilyMembers } from './load-family-members';
import { vietnamToday } from '../../lunar.ts';

export function requiresGenealogy(request: AIChatRequest) {
  if (
    request.context.personId ||
    request.context.referencePersonIds?.length ||
    request.mode === 'genealogy'
  )
    return true;
  // Naming someone of the clan, or asking how two people address each other.
  if (/nguyễn\s+(?:bá|thị|văn)\s|xưng hô|danh xưng|gọi\s.+(?:là|bằng)\s|con của|con cháu|con trai|con gái|cháu\b/iu.test(request.message))
    return true;
  return /gia phả|con ai|cha mẹ|cha\b|mẹ|vợ|chồng|phối ngẫu|anh chị em|anh em|bác|chú|cô\b|cậu|dì|thím|mợ|dượng|con nuôi|cha dượng|mẹ kế|cùng cha|cùng mẹ|ngày giỗ|húy kỵ|tổ tiên|tổ tiên chung|hậu duệ|thủy tổ|thuy to|khai tổ|ông tổ|bà tổ|chi họ|nhánh nội|nhánh ngoại|đời thứ|thành viên|mối quan hệ|quan hệ|là ai|la ai|thông tin|thống kê|trong họ|dòng họ|sống thọ|thọ nhất|lớn tuổi nhất|đông con|bao nhiêu người|đông nhất|nhiều người nhất|lịch sử gia đình|tiểu sử|sự kiện gia đình/i.test(
    request.message,
  );
}

function asksForMemorials(request: AIChatRequest) {
  return /ngày giỗ|húy kỵ|tưởng niệm|cúng giỗ/i.test(request.message);
}

async function membersFor(request: AIChatRequest) {
  return requiresGenealogy(request) || request.mode === 'horoscope'
    ? loadFamilyMembers()
    : ([] as Member[]);
}

function dateInput(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function calendarClientContext(request: AIChatRequest) {
  if (request.context.selectedDate) return request.context;
  const question = request.message.toLocaleLowerCase('vi');
  if (!/hôm nay|ngày mai/.test(question)) return request.context;
  const date = vietnamToday();
  if (question.includes('ngày mai')) date.setDate(date.getDate() + 1);
  return { ...request.context, selectedDate: dateInput(date) };
}

export async function buildAIContext(
  request: AIChatRequest,
): Promise<AIResolvedContext> {
  const members = await membersFor(request);
  const general = buildGeneralContext();
  const warnings: string[] = [];
  const calendarContext = calendarClientContext(request);
  const calendar =
    request.mode === 'calendar' ||
    calendarContext.selectedDate ||
    calendarContext.dateRange
      ? buildCalendarContext(calendarContext)
      : undefined;

  if (calendar?.dateRangeStatus) warnings.push(calendar.dateRangeStatus);

  return {
    mode: request.mode,
    source: request.context.source || 'global',
    appFeatures: general.appFeatures,
    ...(requiresGenealogy(request)
      ? {
          genealogy: buildGenealogyContext({
            members,
            message: request.message,
            personId: request.context.personId,
            referencePersonIds: request.context.referencePersonIds,
            includeMemorials: asksForMemorials(request),
          }),
        }
      : {}),
    ...(calendar ? { calendar } : {}),
    ...(request.mode === 'horoscope'
      ? {
          horoscope: buildHoroscopeContext({
            context: request.context,
            members,
          }),
        }
      : {}),
    warnings,
  };
}
