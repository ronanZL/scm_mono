export const formatDateEnhanced = (date: Date, format: string): string => {
  if (!(date instanceof Date) || isNaN(date.getTime())) {
    return '';
  }
  // 补零
  const pad = (n: number, length = 2) => n.toString().padStart(length, '0');
  // 获取各个时间单位
  const map: Record<string, string> = {
    YYYY: date.getFullYear().toString(),         // 4位年
    YY: date.getFullYear().toString().slice(-2), // 2位年
    MM: pad(date.getMonth() + 1),               // 月 01-12
    M: (date.getMonth() + 1).toString(),       // 月 1-12
    DD: pad(date.getDate()),                    // 日 01-31
    D: date.getDate().toString(),              // 日 1-31
    HH: pad(date.getHours()),                   // 时 00-23
    H: date.getHours().toString(),             // 时 0-23
    hh: pad(date.getHours() % 12 || 12),       // 12小时制 01-12
    h: ((date.getHours() % 12) || 12).toString(),
    mm: pad(date.getMinutes()),                 // 分 00-59
    m: date.getMinutes().toString(),
    ss: pad(date.getSeconds()),                 // 秒 00-59
    SS: pad(date.getSeconds()),                 // 秒 00-59
    s: date.getSeconds().toString(),
    A: date.getHours() < 12 ? 'AM' : 'PM',     // 上午/下午
    a: date.getHours() < 12 ? 'am' : 'pm'
  };
  return format.replace(
    /YYYY|YY|MM|M|DD|D|HH|H|hh|h|mm|m|ss|s|A|a/g,
    (matched) => map[matched]
  );
}
