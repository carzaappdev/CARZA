import 'server-only';
import {
  getPartsApplication,
  getServiceApplication,
  type PartsApplicationView,
  type ServiceApplicationView,
  type TypedClient,
} from '@carza/db';
import {
  PART_CATEGORY_LABELS,
  formatDay,
  isAddedShop,
  serviceTitle,
  stateName,
  type ShopKind,
  type VerificationStatus,
} from '@carza/shared';

/**
 * A shop's application as its status page and its correction form need it, whichever kind of shop it
 * is. RLS returns the application itself to the business's owner and Carza only: for anyone else on
 * the team `facts` is empty.
 */
export type ShopStanding = {
  /** The business's id. */
  id: string;
  status: VerificationStatus;
  paused: boolean;
  /** The day Carza received it, on the business's own clock. */
  received: string;
  /** What Carza last told the applicant, if anything. */
  reviewMessage: string | null;
  /** What was sent, as label and value rows. */
  facts: [string, string | null | undefined][];
  /**
   * The business's name when this shop was added to it (isAddedShop), null when the shop is all the
   * business is. An added shop says nothing about the business itself: it has the shorter form.
   */
  addedTo: string | null;
  /** The same answers as that form's fields, to correct and send back. */
  form: Record<string, string>;
};

type Found = ServiceApplicationView | PartsApplicationView;

type Fact = ShopStanding['facts'][number];
type Application = NonNullable<Found['application']>;

/** Where the business is: for Carza's review, never public. */
const address = (found: Found): Fact => [
  'Business address',
  [found.address_line1, found.address_line2, `${found.city}, ${found.region} ${found.postal_code}`]
    .filter(Boolean)
    .join(', '),
];

/** How Carza reaches the business, and who applied. */
const contact = (found: Found, app: Application): Fact[] => [
  ['Business email', found.email],
  ['Website', found.website],
  ['Representative', `${app.representative_name}, ${app.representative_title}`],
];

const registration = (app: Application) =>
  [stateName(app.registration_state), app.registration_number].filter(Boolean).join(' · ');

/** What both forms ask about the shop and the person applying. `named`: what a blank name stands for. */
const shopForm = (found: Found, named: string | undefined): Record<string, string> => ({
  // Left blank when it's the same, so that name keeps being used.
  publicName: found.shop.name === named ? '' : found.shop.name,
  registrationNumber: found.application?.registration_number ?? '',
  categories: found.shop.categories.join(','),
  description: found.shop.description ?? '',
  representativeName: found.application?.representative_name ?? '',
  representativeTitle: found.application?.representative_title ?? '',
});

/** The whole application: the shop, and the business it is all of. */
const businessForm = (found: Found): Record<string, string> => ({
  ...shopForm(found, found.application?.legal_name),
  legalName: found.application?.legal_name ?? '',
  registrationState: found.application?.registration_state ?? '',
  addressLine1: found.address_line1,
  addressLine2: found.address_line2 ?? '',
  postalCode: found.postal_code,
  website: found.website ?? '',
  email: found.email ?? '',
});

/** The shorter form, for a shop added to a business: the shop's own answers and nothing of the business. */
const additionForm = (found: Found): Record<string, string> => ({
  ...shopForm(found, found.name),
  postalCode: found.shop.postal_code,
  phone: found.shop.phone ?? '',
});

function serviceStanding(found: ServiceApplicationView): ShopStanding {
  const { shop, application: app } = found;
  const added = isAddedShop(
    { dealer: found.verification_status, service: shop.status, parts: found.other?.status ?? null },
    'service',
  );
  return {
    id: found.id,
    status: shop.status,
    paused: shop.paused,
    received: formatDay(app ? app.submitted_at : shop.created_at, shop.timezone),
    reviewMessage: app?.review_message ?? null,
    facts: app
      ? [
          ['Legal name', app.legal_name],
          ['Shop name', shop.name],
          ['Registration', registration(app)],
          ['Services', shop.categories.map(serviceTitle).filter(Boolean).join(', ')],
          ['About your shop', shop.description],
          address(found),
          [
            'Your listing shows',
            shop.address_line1 ? 'Your street address' : `${shop.city}, ${shop.region} only`,
          ],
          ['Phone', shop.phone ?? found.phone],
          ...contact(found, app),
        ]
      : [],
    addedTo: added ? found.name : null,
    form: added
      ? {
          ...additionForm(found),
          addressLine1: shop.address_line1 ?? '',
          addressLine2: shop.address_line2 ?? '',
        }
      : {
          ...businessForm(found),
          showAddress: shop.address_line1 ? 'on' : '',
          phone: shop.phone ?? found.phone ?? '',
        },
  };
}

function partsStanding(found: PartsApplicationView): ShopStanding {
  const { shop, application: app } = found;
  const added = isAddedShop(
    { dealer: found.verification_status, service: found.other?.status ?? null, parts: shop.status },
    'parts',
  );
  return {
    id: found.id,
    status: shop.status,
    paused: shop.paused,
    // A parts shop keeps no clock of its own: its business's.
    received: formatDay(app ? app.submitted_at : shop.created_at, found.timezone),
    reviewMessage: app?.review_message ?? null,
    facts: app
      ? [
          ['Legal name', app.legal_name],
          ['Shop name', shop.name],
          ['Registration', registration(app)],
          ['Parts you sell', shop.categories.map((c) => PART_CATEGORY_LABELS[c]).join(', ')],
          ['About your shop', shop.description],
          address(found),
          [
            'Your shop page shows',
            `${shop.city}, ${shop.region}${shop.phone ? ' and your phone number' : ''}`,
          ],
          ['Business phone', found.phone],
          ...contact(found, app),
        ]
      : [],
    addedTo: added ? found.name : null,
    form: added
      ? additionForm(found)
      : {
          ...businessForm(found),
          showPhone: shop.phone ? 'on' : '',
          phone: found.phone ?? shop.phone ?? '',
        },
  };
}

/** Where one business's shop of this kind stands. Null if it has none, or it isn't theirs to see. */
export async function getShopStanding(
  supabase: TypedClient,
  kind: ShopKind,
  dealershipId: string,
): Promise<ShopStanding | null> {
  if (kind === 'service') {
    const found = await getServiceApplication(supabase, dealershipId);
    return found && serviceStanding(found);
  }
  const found = await getPartsApplication(supabase, dealershipId);
  return found && partsStanding(found);
}
