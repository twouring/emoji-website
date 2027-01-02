'use strict';

// Translate earlier Stay Square labels on display or during a menu migration.
// Keep stored plan codes, prices and order snapshots intact.
function zoneText(value, lang = 'zh') {
  if (typeof value !== 'string') return value;
  if (lang === 'ja') return value.replace(/自由席/g, '3階開放エリア Public Zone')
    .replace(/指定席/g, '2階専用エリア Private Zone').replace(/Zone(?=月額|追加)/g, 'Zone ');
  if (lang === 'ko') return value.replace(/(?:Stay Square )?자유석/g, '3층 개방 구역 Public Zone')
    .replace(/지정석/g, '2층 전용 구역 Private Zone');
  if (lang === 'en') return value.replace(/\b(?:Stay Square )?open[ -]seats?\b/gi, '3F Public Zone')
    .replace(/\bassigned[ -]seats?\b/gi, '2F Private Zone');
  return value.replace(/自由席/g, '三樓開放區 Public Zone').replace(/指定席(?!號)/g, '二樓專屬區 Private Zone')
    .replace(/(Public|Private) Zone(?=[\u3400-\u9fff])/g, '$1 Zone ');
}
module.exports = { zoneText };
