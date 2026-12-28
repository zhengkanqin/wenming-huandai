const MAX_LOGISTICS_COUNT = 1_000_000;
const MAX_LOGISTICS_TOTAL = 4_000_000;
const MAX_LOGISTICS_ROWS = 32;
const MAX_LOGISTICS_ADDRESS = 128;
const MAX_LOGISTICS_ITEM = 256;
const MAX_LOGISTICS_GROUP = 48;

const stockLongMaximum = 9_223_372_036_854_775_807n;

export function validStockAmount(value) {
  if (typeof value === 'number') {
    return Number.isSafeInteger(value) && value >= 0;
  }
  if (typeof value === 'bigint') {
    return value >= 0n && value <= stockLongMaximum;
  }
  if (typeof value !== 'string' || !/^(0|[1-9]\d*)$/.test(value)) return false;
  try {
    return BigInt(value) <= stockLongMaximum;
  } catch {
    return false;
  }
}

export function parseStockJson(raw) {
  return JSON.parse(raw,(key,value,source)=>{
    const token=source?.source;
    if(typeof value==='number'&&!Number.isSafeInteger(value)&&/^(?:0|[1-9]\d*)$/.test(token||'')){
      try{return BigInt(token);}catch{return value;}
    }
    return value;
  });
}

export function stockAmount(value) {
  if(typeof value==='bigint')return value<=BigInt(Number.MAX_SAFE_INTEGER)?Number(value):value;
  if(typeof value==='string'){
    try{
      const amount=BigInt(value);
      if(amount>=0n&&amount<=stockLongMaximum)
        return amount<=BigInt(Number.MAX_SAFE_INTEGER)?Number(amount):amount;
    }catch{}
  }
  return value;
}

function optionalCount(value) {
  if (value == null || value === '') return null;
  if (typeof value === 'string' && !/^[1-9]\d*$/.test(value)) return false;
  if (typeof value !== 'number' && typeof value !== 'string') return false;
  const count = Number(value);
  return Number.isSafeInteger(count) && count > 0 && count <= MAX_LOGISTICS_COUNT
    ? count
    : false;
}

function optionalText(value, maximum) {
  if (value == null) return '';
  return typeof value === 'string' && value.length <= maximum && !/[\x00-\x1f\x7f]/.test(value)
    ? value.trim()
    : null;
}

function splitFields(value) {
  const fields = [];
  let current = '';
  let quoted = false;
  for (const character of value) {
    if (character === '"') quoted = !quoted;
    if (character === ',' && !quoted) {
      fields.push(current);
      current = '';
    } else current += character;
  }
  if (quoted) return null;
  fields.push(current);
  return fields;
}

function unquote(value) {
  const raw = value.trim();
  if (!raw.startsWith('"') && !raw.endsWith('"')) return raw;
  if (raw.length < 2 || !raw.startsWith('"') || !raw.endsWith('"')) return null;
  return raw.slice(1, -1).replaceAll('""', '"');
}

function validateOrder(order) {
  if (!order || typeof order !== 'object' || Array.isArray(order)) return null;
  const allowed = new Set(['name', 'item', 'items', 'count', 'address']);
  if (Object.keys(order).some(key => !allowed.has(key))) return null;

  const name = optionalText(order.name, MAX_LOGISTICS_GROUP);
  const item = optionalText(order.item, MAX_LOGISTICS_ITEM);
  const address = optionalText(order.address, MAX_LOGISTICS_ADDRESS);
  const count = optionalCount(order.count);
  if (name === null || item === null || address === null || count === false) return null;
  if (Object.hasOwn(order, 'address') && order.address == null ||
      Object.hasOwn(order, 'count') && count == null ||
      Object.hasOwn(order, 'name') && order.name == null ||
      Object.hasOwn(order, 'item') && order.item == null) return null;
  if (name && item || order.name != null && !name || order.item != null && !item) return null;
  if (order.items != null && (name || item || !Array.isArray(order.items) ||
      order.items.length < 1 || order.items.length > MAX_LOGISTICS_ROWS)) return null;

  if (Array.isArray(order.items)) {
    const items = [];
    let total = 0;
    for (const row of order.items) {
      if (!row || typeof row !== 'object' || Array.isArray(row) ||
          Object.keys(row).some(key => !['item', 'count', 'address'].includes(key))) return null;
      const rowItem = optionalText(row.item, MAX_LOGISTICS_ITEM);
      const rowAddress = optionalText(row.address, MAX_LOGISTICS_ADDRESS);
      const rowCount = optionalCount(row.count);
      if (!rowItem || rowItem === null || rowAddress === null || rowCount === false) return null;
      if (row.item == null || !rowItem) return null;
      if (Object.hasOwn(row, 'count') && rowCount == null ||
          Object.hasOwn(row, 'address') && row.address == null) return null;
      if (rowCount != null) total += rowCount;
      items.push({
        item: rowItem,
        ...(rowCount == null ? {} : {count: rowCount}),
        ...(rowAddress ? {address: rowAddress} : {})
      });
    }
    if (count != null) total += count * items.filter(row => row.count == null).length;
    if (total > MAX_LOGISTICS_TOTAL) return null;
    return {
      ...(address ? {address} : {}),
      items,
      ...(count == null ? {} : {count})
    };
  }

  if (item) return {
    ...(address ? {address} : {}),
    items: [{item, ...(count == null ? {} : {count})}]
  };

  return {
    ...(address ? {address} : {}),
    items: [],
    ...(name ? {name} : {}),
    ...(count == null ? {} : {count})
  };
}

function parseJsonOrder(value) {
  let order;
  try {
    order = JSON.parse(value);
  } catch {
    return null;
  }
  return validateOrder(order);
}

function parseTextOrder(value) {
  const fields = splitFields(value);
  if (!fields) return null;
  const keyed = fields.some(field => field.includes('='));
  if (!keyed) {
    if (fields.length > 3 || fields.length < 1) return null;
    const item = unquote(fields[0]);
    if (!item) return null;
    const count = fields.length > 1 ? optionalCount(fields[1]) : null;
    const address = fields.length > 2 ? unquote(fields[2]) : '';
    if (count === false || address === null || address.length > MAX_LOGISTICS_ADDRESS) return null;
    return validateOrder({item, ...(count == null ? {} : {count}), ...(address ? {address} : {})});
  }

  let implicitName = '';
  let start = 0;
  if (fields[0] && !fields[0].includes('=')) {
    implicitName = unquote(fields[0]);
    if (implicitName === null) return null;
    start = 1;
  }
  const order = implicitName ? {name: implicitName} : {};
  for (const field of fields.slice(start)) {
    const equals = field.indexOf('=');
    if (equals <= 0) return null;
    const key = field.slice(0, equals).trim();
    const value = unquote(field.slice(equals + 1));
    if (!['name', 'item', 'count', 'address'].includes(key) || value == null ||
        Object.hasOwn(order, key)) return null;
    order[key] = key === 'count' && value === '' ? null : value;
  }
  return validateOrder(order);
}

export function parseLogisticsValue(raw) {
  if (raw == null || raw === '') return {items: [], address: ''};
  if (typeof raw !== 'string') return validateOrder(raw);
  const value = raw.trim();
  if (!value) return {items: [], address: ''};
  if (value.startsWith('{')) return parseJsonOrder(value);
  if (value.startsWith('[')) return null;
  if (value.includes(',') || value.includes('=')) return parseTextOrder(value);
  if (/^[a-z0-9_.-]+:[a-z0-9/._-]+$/.test(value)) {
    return validateOrder({item: value});
  }
  return validateOrder({name: value});
}

export function serializeLogisticsValue(order) {
  const candidate = {...order};
  if (Array.isArray(candidate.items) && candidate.items.length === 0) delete candidate.items;
  const normalized = validateOrder(candidate);
  if (!normalized) return '';
  const payload = {};
  if (normalized.name) payload.name = normalized.name;
  else if (normalized.items.length) payload.items = normalized.items;
  if (normalized.count != null) payload.count = normalized.count;
  if (normalized.address) payload.address = normalized.address;
  return JSON.stringify(payload);
}
