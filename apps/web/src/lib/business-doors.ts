/**
 * The three business logins (Dealer since 2026-12-08; Service and Parts since 2026-12-10). One business
 * can hold several kinds under the same login and team, and Carza approves each kind separately. A
 * door only decides the wording and which kind someone applies for: the same account system is
 * behind all three, and the server works out where a signed-in person belongs.
 */
export const BUSINESS_DOORS = {
  dealer: {
    area: '/dealer',
    name: 'Dealer',
    business: 'dealership',
    login: 'Dealer Login',
    join: 'Create Dealer Account',
    tools: 'Dealer Tools',
    headline: ['Your dealership.', 'Your CARZA.'],
    pitch:
      'The tools for extraordinary inventory, all in one place. Exclusive access for CARZA-approved dealerships.',
    lock: 'Authorized dealer log in',
    verified: 'Verified dealership access',
    who: 'Only dealerships approved by CARZA and employees with active, authorized memberships can access Dealer Tools.',
    newcomer: 'New dealership?',
  },
  service: {
    area: '/service-shop',
    name: 'Service',
    business: 'shop',
    login: 'Service Login',
    join: 'Create Service Account',
    tools: 'Service Tools',
    headline: ['Your shop.', 'Your CARZA.'],
    pitch:
      'Be found by drivers near you, and answer them in one place. Exclusive access for CARZA-approved service shops.',
    lock: 'Authorized service log in',
    verified: 'Verified shop access',
    who: 'Only service shops approved by CARZA and team members with active, authorized memberships can access Service Tools.',
    newcomer: 'New shop?',
  },
  parts: {
    area: '/parts-shop',
    name: 'Parts',
    business: 'parts business',
    login: 'Parts Login',
    join: 'Create Parts Account',
    tools: 'Parts Tools',
    headline: ['Your parts.', 'Your CARZA.'],
    pitch:
      'Put your prices on the parts drivers are looking for, with a link to your own store. Exclusive access for CARZA-approved parts businesses.',
    lock: 'Authorized parts log in',
    verified: 'Verified parts business access',
    who: 'Only parts businesses approved by CARZA and team members with active, authorized memberships can access Parts Tools.',
    newcomer: 'New parts business?',
  },
} as const;

export type BusinessDoor = keyof typeof BUSINESS_DOORS;

/**
 * The doors that are open: the ones the first welcome screen offers. Parts Login joins them when the
 * parts business's side is built (it is next); until then nothing links to a door with nothing
 * behind it.
 */
export const OPEN_DOORS = ['dealer', 'service'] as const satisfies readonly BusinessDoor[];
