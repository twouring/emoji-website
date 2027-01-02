'use strict';

// One set of notes per product family. These are menu descriptions, never order-line notes.
const notes = (zh_cn, en, ja, ko) => ({ note_zh_cn:zh_cn, note_en:en, note_ja:ja, note_ko:ko });
const open = notes(
  '含阁楼、猫咪房、电话亭、Wi-Fi、电源和自助吧。二楼专属区另计。',
  'Includes the loft, cat room, phone booths, Wi-Fi, power outlets and self-service bar. The 2F Private Area costs extra.',
  'ロフト、猫の部屋、電話ブース、Wi-Fi、電源、セルフサービスバーを利用できます。2階専用エリアは別料金です。',
  '다락방, 고양이 방, 전화 부스, Wi-Fi, 콘센트, 셀프 바를 이용할 수 있습니다. 2층 전용 구역은 별도 요금입니다.'
);
function assigned(peak) {
  return notes(
    '含个人席、淋浴间、配有电视和音响的交谊厅，以及同时段的三楼开放区。' +
      (peak ? '周五和周六各自从 18:00 至次日 06:00 前入场适用高峰价。' : '按入场时间计价。'),
    'Includes a personal seat, showers, a lounge with a TV and sound system, and access to the 3F Public Area for the same period. ' +
      (peak ? 'Peak rates apply to check-ins from 18:00 on Friday and Saturday until before 06:00 the following morning.' : 'The rate depends on your check-in time.'),
    '個人席、シャワー室、テレビとオーディオ付きのラウンジに加え、同じ時間帯に3階開放エリアも利用できます。' +
      (peak ? '金曜・土曜の各18:00から翌朝06:00前までの入場はピーク料金です。' : '入場時刻によって料金が決まります。'),
    '개인 좌석, 샤워실, TV와 음향 시설을 갖춘 라운지와 같은 시간대의 3층 개방 구역을 이용할 수 있습니다. ' +
      (peak ? '금요일과 토요일 각각 18:00부터 다음 날 06:00 전까지 입장하면 피크 요금이 적용됩니다.' : '입장 시각에 따라 요금이 결정됩니다.')
  );
}
const monthly = notes(
  '整月保留 10 席中的 1 席。全天可使用个人席、淋浴间、配有电视和音响的交谊厅及三楼开放区。',
  'One of 10 seats is reserved for the month. Includes 24-hour access to your seat, showers, a lounge with a TV and sound system, and the 3F Public Area.',
  '全10席のうち1席を1か月間確保します。個人席、シャワー室、テレビとオーディオ付きのラウンジ、3階開放エリアを24時間利用できます。',
  '총 10석 중 한 자리를 한 달간 예약합니다. 개인 좌석, 샤워실, TV와 음향 시설을 갖춘 라운지, 3층 개방 구역을 24시간 이용할 수 있습니다.'
);
const mattress = notes(
  '二楼专属区加购。此项不含住宿，不提供过夜服务。',
  'Available as an add-on in the 2F Private Area. Overnight stays are not offered.',
  '2階専用エリアの追加オプションです。宿泊サービスはありません。',
  '2층 전용 구역에서 추가로 구매할 수 있습니다. 숙박 서비스는 제공하지 않습니다.'
);
const openOvertime = notes(
  '超时 15 分钟内免费，超过后每满或不足 1 小时按 1 小时计费。',
  'The first 15 minutes of overtime are free. Each additional hour or part of an hour is charged as one hour.',
  '超過15分までは無料です。その後は1時間単位で端数を切り上げて精算します。',
  '초과 15분까지는 무료입니다. 이후에는 1시간 미만도 1시간으로 계산합니다.'
);
const privateOvertime = notes(
  '按首次入场票种计费，宽限 15 分钟。',
  'The original check-in rate applies after a 15-minute grace period.',
  '15分の猶予時間を過ぎると、初回入場時の券種に応じて課金されます。',
  '15분의 유예 시간이 지나면 최초 입장권 기준으로 요금이 부과됩니다.'
);
const upgrade = notes(
  '从原入场时间起算，按原票时段补差额。',
  'Time runs from the original check-in. Pay the difference at the original rate.',
  '初回入場時刻から起算し、元の券の料金区分で差額をお支払いください。',
  '최초 입장 시각부터 계산하며 기존 입장권 요금 구분에 따라 차액만 결제합니다.'
);
const fullDay = notes(
  '按原票补差额，从首次入场起共 12 小时。无法使用完整票期时请勿升级。',
  'Pay the difference for a total of 12 hours from the original check-in. Only upgrade if the full period is available.',
  '差額のお支払いで初回入場時刻から計12時間になります。全時間帯を利用できる場合のみ変更してください。',
  '차액을 결제하면 최초 입장 시각부터 총 12시간 이용할 수 있습니다. 전체 시간 이용이 가능한 경우에만 변경하세요.'
);
const personal = notes(
  '三楼开放区加购个人席，请先确认有空位。只收差额，不更改座位号或入场时长。',
  'Check seat availability before adding a personal seat to a 3F Public Area pass. Charge only the difference. The seat number and duration stay the same.',
  '3階開放エリアの利用券に個人席を追加する前に、空席をご確認ください。差額のみ精算し、席番号と利用時間は変わりません。',
  '3층 개방 구역 이용권에 개인 좌석을 추가하기 전에 빈자리를 확인하세요. 차액만 결제하며 좌석 번호와 이용 시간은 그대로입니다.'
);
const member = notes(
  '有效会员免费登记入场，不限时，用于统计座位使用率。',
  'Members with an active pass check in free of charge with no time limit. Check-ins count towards seat occupancy.',
  '有効な会員資格をお持ちの方は無料・時間制限なしで入場できます。入場記録は座席利用率の集計に使用します。',
  '유효한 회원권이 있으면 시간제한 없이 무료로 입장할 수 있습니다. 입장 기록은 좌석 이용률 집계에 사용합니다.'
);
const other = notes('在 POS 输入金额。', 'Enter the amount in the POS.', 'POSで金額を入力してください。', 'POS에서 금액을 입력하세요.');

const fixed = {
  m_stay_space_entry_4_hours: ['空间使用费｜三楼开放区半日 6 小时', open],
  m_stay_space_entry_12_hours: ['空间使用费｜三楼开放区全日 12 小时', open],
  m_stay_space_assigned_month: ['空间使用费｜二楼专属区包月', monthly],
  m_stay_space_assigned_mattress: ['二楼专属区加购｜床垫', mattress],
  m_stay_space_overtime_1_hour: ['空间使用费｜三楼开放区超时 1 小时', openOvertime],
  m_stay_space_overtime_fixed: ['空间使用费｜二楼专属区普通时段超时 1 小时', privateOvertime],
  m_stay_space_overtime_peak: ['空间使用费｜二楼专属区高峰时段超时 1 小时', privateOvertime],
  m_stay_space_member_entry: ['会员入场', member],
  m_stay_upgrade_open: ['三楼开放区｜半日升全日', fullDay],
  m_stay_upgrade_fixed: ['二楼专属区普通时段｜半日升全日', fullDay],
  m_stay_upgrade_fixed_peak: ['二楼专属区高峰时段｜半日升全日', fullDay],
  m_stay_other: ['其他', other],
};
function copyOf(id) {
  if (Object.hasOwn(fixed, id)) return fixed[id];
  const peak = id.endsWith('_peak');
  const suffix = peak ? '（高峰）' : '';
  const seat = /^m_stay_space_assigned_(\d+)_hours(?:_peak)?$/.exec(id);
  if (seat) return ['空间使用费｜二楼专属区 ' + seat[1] + ' 小时' + suffix, assigned(peak)];
  const extension = /^m_stay_upgrade_fixed_(\d+)_(\d+)(?:_peak)?$/.exec(id);
  if (extension) return ['二楼专属区｜' + extension[1] + ' 升 ' + extension[2] + ' 小时' + suffix, upgrade];
  const addon = /^m_stay_personal_(6h|12h|extend)(?:_peak)?$/.exec(id);
  if (addon) {
    const title = addon[1] === 'extend' ? '个人席加购｜6 延至 12 小时' : '加购个人席｜' + addon[1].slice(0,-1) + ' 小时';
    return [title + (suffix || '（普通）'), personal];
  }
  throw Error('Missing STAY menu copy for ' + id);
}

function stayMenuCopy(item) {
  const [zh_cn, descriptions] = copyOf(item.id);
  const en = item.en.replace(/^Public Area/, '3F Public Area').replace(/^(Private Area|Personal seat)/, '2F $1');
  return { zh_cn, en, ...descriptions, ...(item.id === 'm_stay_other' && {note:'在 POS 輸入金額。'}) };
}
module.exports = { stayMenuCopy };
