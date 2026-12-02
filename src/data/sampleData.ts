import type { Participant, Prize } from '../types/raffle';

export const SAMPLE_PARTICIPANTS_RAW: Array<{ name: string; detail: string; detail2: string }> = [
  { name: 'กฤตเมธ วงศ์สุวรรณ', detail: 'วิศวกรรมซอฟต์แวร์', detail2: 'EMP-101' },
  { name: 'พิมพ์ชนก รัตนไพศาล', detail: 'การตลาดดิจิทัล', detail2: 'EMP-102' },
  { name: 'ธนากร เจริญสุข', detail: 'ฝ่ายขายองค์กร', detail2: 'EMP-103' },
  { name: 'ณัฐณิชา พงษ์พิพัฒน์', detail: 'ออกแบบผลิตภัณฑ์', detail2: 'EMP-104' },
  { name: 'ศุภณัฐ อินทรกำแหง', detail: 'บัญชีและการเงิน', detail2: 'EMP-105' },
  { name: 'วริศรา สิริวัฒนากูล', detail: 'ทรัพยากรบุคคล', detail2: 'EMP-106' },
  { name: 'ปิยวัฒน์ ธรรมรงค์', detail: 'ปฏิบัติการระบบ', detail2: 'EMP-107' },
  { name: 'ชนิกานต์ เลิศล้ำ', detail: 'บริหารลูกค้า', detail2: 'EMP-108' },
  { name: 'ภานุพงศ์ ศรีสวัสดิ์', detail: 'วิเคราะห์ข้อมูล', detail2: 'EMP-109' },
  { name: 'อริสรา กิตติคุณ', detail: 'ประชาสัมพันธ์', detail2: 'EMP-110' },
  { name: 'เจษฎาภรณ์ มั่งมี', detail: 'จัดซื้อและพัสดุ', detail2: 'EMP-111' },
  { name: 'นันทิดา เตชะวณิช', detail: 'พัฒนาธุรกิจ', detail2: 'EMP-112' },
  { name: 'ธีรภัทร โชติช่วง', detail: 'วิศวกรรมซอฟต์แวร์', detail2: 'EMP-113' },
  { name: 'กัญญารัตน์ ภูริปัญญา', detail: 'การตลาดดิจิทัล', detail2: 'EMP-114' },
  { name: 'วรัญญู สุขเกษม', detail: 'บริการหลังการขาย', detail2: 'EMP-115' },
  { name: 'พัชราภา บุญมี', detail: 'กฎหมายและกำกับ', detail2: 'EMP-116' },
  { name: 'อนุชา ไชยชนะ', detail: 'โลจิสติกส์', detail2: 'EMP-117' },
  { name: 'สุพิชชา นามวงศ์', detail: 'ออกแบบผลิตภัณฑ์', detail2: 'EMP-118' },
  { name: 'รชต อมรรัตน์', detail: 'วิเคราะห์ข้อมูล', detail2: 'EMP-119' },
  { name: 'เมธาวี เกียรติศักดิ์', detail: 'ฝ่ายขายองค์กร', detail2: 'EMP-120' },
  { name: 'ภูวดล พิทักษ์พงศ์', detail: 'ปฏิบัติการระบบ', detail2: 'EMP-121' },
  { name: 'ฐิติมา วัฒนากูล', detail: 'ทรัพยากรบุคคล', detail2: 'EMP-122' },
  { name: 'จักรพรรดิ แสงทอง', detail: 'บริหารโครงการ', detail2: 'EMP-123' },
  { name: 'แพรวา ดวงดี', detail: 'ลูกค้าสัมพันธ์', detail2: 'EMP-124' },
];

export const DEFAULT_PRIZES: Prize[] = [
  {
    id: 'prize-1',
    name: 'รางวัลที่ 1 · iPhone 16 Pro',
    totalQuantity: 1,
    remainingQuantity: 1,
    description: 'รางวัลใหญ่ประจำค่ำคืน',
  },
  {
    id: 'prize-2',
    name: 'รางวัลที่ 2 · ทองคำแท่ง 1 สลึง',
    totalQuantity: 2,
    remainingQuantity: 2,
    description: 'ทองคำแท้ 96.5%',
  },
  {
    id: 'prize-3',
    name: 'รางวัลที่ 3 · บัตรกำนัลช้อปปิ้ง 2,000 บาท',
    totalQuantity: 5,
    remainingQuantity: 5,
    description: 'ใช้ได้ทุกสาขาทั่วประเทศ',
  },
];

export function createSampleParticipants(): Participant[] {
  const now = Date.now();
  return SAMPLE_PARTICIPANTS_RAW.map((item, idx) => ({
    id: `sample-${now}-${idx}`,
    name: item.name,
    detail: item.detail,
    detail2: item.detail2,
    wonCount: 0,
    addedAt: now + idx,
  }));
}
