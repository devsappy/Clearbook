export interface SourceTagStyle {
  key: string;
  label: string;
  className: string;
}

const SOURCE_STYLES: Record<string, { label: string; className: string }> = {
  shopify: {
    label: 'Shopify',
    className: 'bg-[#DCFCE7] text-[#15803D] border-[#BBF7D0]',
  },
  daraz: {
    label: 'Daraz',
    className: 'bg-[#FFEDD5] text-[#C2410C] border-[#FED7AA]',
  },
  woocommerce: {
    label: 'WooCommerce',
    className: 'bg-[#F3E8FF] text-[#7E22CE] border-[#E9D5FF]',
  },
  custom_website: {
    label: 'Custom Web',
    className: 'bg-[#E0E7FF] text-[#3730A3] border-[#C7D2FE]',
  },
  store_custom: {
    label: 'Web Store',
    className: 'bg-[#E0E7FF] text-[#3730A3] border-[#C7D2FE]',
  },
  store_api: {
    label: 'Store API',
    className: 'bg-[#E0E7FF] text-[#3730A3] border-[#C7D2FE]',
  },
  facebook_shop: {
    label: 'Facebook Shop',
    className: 'bg-[#DBEAFE] text-[#1D4ED8] border-[#BFDBFE]',
  },
  courier_import: {
    label: 'Courier Order',
    className: 'bg-[#FEF3C7] text-[#B45309] border-[#FDE68A]',
  },
  courier_sheet_upload: {
    label: 'Courier Sheet',
    className: 'bg-[#FEF3C7] text-[#B45309] border-[#FDE68A]',
  },
  steadfast: {
    label: 'Steadfast',
    className: 'bg-[#FEF3C7] text-[#B45309] border-[#FDE68A]',
  },
  pathao: {
    label: 'Pathao',
    className: 'bg-[#FCE7F3] text-[#BE185D] border-[#FBCFE8]',
  },
  redx: {
    label: 'RedX',
    className: 'bg-[#FEE2E2] text-[#B91C1C] border-[#FECACA]',
  },
  bulk_upload: {
    label: 'CSV Upload',
    className: 'bg-[#F1F5F9] text-[#475569] border-[#E2E8F0]',
  },
  pos: {
    label: 'POS',
    className: 'bg-[#CCFBF1] text-[#0F766E] border-[#99F6E4]',
  },
  manual: {
    label: 'Manual',
    className: 'bg-[#F8FAFC] text-[#64748B] border-[#E2E8F0]',
  },
};

function formatCourierPrefix(courier?: string | null): string | null {
  const c = (courier || '').trim().toLowerCase();
  if (!c) return null;
  if (c === 'redx') return 'RedX';
  return c.charAt(0).toUpperCase() + c.slice(1);
}

/**
 * Formats a product or order origin source + optional courier into a consistent badge style.
 */
export function getSourceTag(source?: string | null, couriers?: Array<string | null> | string | null): SourceTagStyle {
  const raw = (source || 'manual').trim().toLowerCase();
  const courierList = Array.isArray(couriers)
    ? couriers.map((c) => (c || '').trim().toLowerCase()).filter(Boolean)
    : couriers
      ? [(couriers || '').trim().toLowerCase()].filter(Boolean)
      : [];

  if ((raw === 'courier_import' || raw === 'courier_sheet_upload') && courierList.length === 1) {
    const cName = formatCourierPrefix(courierList[0]);
    if (cName) {
      const courierStyle = SOURCE_STYLES[courierList[0]];
      return {
        key: raw,
        label: raw === 'courier_sheet_upload' ? `${cName} Sheet` : `${cName} Order`,
        className: courierStyle?.className || SOURCE_STYLES[raw].className,
      };
    }
  }

  const preset = SOURCE_STYLES[raw];
  if (preset) {
    return { key: raw, ...preset };
  }

  const formatted = raw
    .split('_')
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
  return {
    key: raw || 'manual',
    label: formatted || 'Manual',
    className: 'bg-[#F1F5F9] text-[#475569] border-[#E2E8F0]',
  };
}
