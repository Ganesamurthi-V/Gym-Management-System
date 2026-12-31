/** The answer's data, or null when the server refused. Throws when the network or the body fails. */
async function load(url: string) {
  const res = await fetch(url)
  const json = await res.json()
  return res.ok && json.data ? json.data : null
}

/**
 * What the Add member form is prefilled with. The three requests are independent, so they start together and the
 * form is ready after the slowest instead of the sum. Each is applied as it arrives, one failing does not stop the
 * others, and nothing is applied without a gym. Rejects when any request fails on the network.
 */
export async function loadNewMemberDefaults(apply: {
  gym: (gym: any) => void
  nextNumber: (next: number) => void
  upi: (config: any) => void
}): Promise<void> {
  const gym = load('/api/account/gym')
  const after = (url: string, use: (data: any) => void) =>
    Promise.all([gym, load(url)]).then(([g, data]) => { if (g && data) use(data) })

  await Promise.all([
    gym.then(g => { if (g) apply.gym(g) }),
    after('/api/members/next-number', data => apply.nextNumber(data.next_number)),
    after('/api/account/upi-config', apply.upi),
  ])
}
