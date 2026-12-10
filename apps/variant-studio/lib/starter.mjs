const topics = [
  ['purpose', 'Purpose', 'Find care and support services that cover a chosen town or suburb.', 'Find nearby independent workers and negotiate support directly.'],
  ['users', 'Target users', 'People with disabilities, chosen supporters and local providers.', 'People with disabilities, independent workers and chosen supporters.'],
  ['geo', 'Geographic scope', 'Search by a town or suburb and check actual service coverage.', 'Use a chosen locality and approximate travel range.'],
  ['journey', 'Core workflow', 'Find services, compare evidence, check proposed disclosures and choose whether to enquire.', 'Draft a request, review offers, negotiate terms and decide whether to proceed.'],
  ['access', 'Accessibility', 'Target WCAG 2.2 AA. Provide an accessible list, keyboard and switch controls, and AAC-friendly enquiry text.', 'Target WCAG 2.2 AA. Support asynchronous AAC and text, keyboard and switch controls, and accessible terms review.'],
  ['inputs', 'Data inputs', 'Service categories, stated coverage, accessibility details and dated availability.', 'Approximate location, task and timing, opted-in worker profiles and versioned terms.'],
  ['people', 'Participant and supplier interactions', 'Providers maintain listings. Participants choose when to contact a provider and what to share.', 'Participants and workers choose whether to engage. Partners can offer a participant-selected backup.'],
  ['privacy', 'Privacy, consent and control', 'Preview the recipient, purpose and data before sharing. Provide consent withdrawal.', 'Keep public location coarse. Disclose precise details only when authorised for a specific purpose.'],
  ['tech', 'Technical dependencies', 'Core identity, consent and audit, plus Search and Care handoff.', 'Core identity, consent and audit, plus scoped messaging, Workforce, Agreements and allocation.'],
  ['pilot', 'Pilot assumptions', 'Begin with non-exclusive provider partners and an accessible synthetic discovery rehearsal.', 'Begin with synthetic offers and cancellation rehearsal. Include independent workers and optional continuity partners.'],
  ['risks', 'Principal risks', 'Unclear coverage, stale availability and inaccessible enquiries.', 'Address exposure, pressure to accept an offer and conflicting commitments.'],
  ['actions', 'Next actions', 'Choose a pilot locality and test the list-first enquiry workflow.', 'Define independent engagement options and rehearse counteroffers and withdrawals.']
];
const flow = entries => entries.map(([id, title, detail, exception]) => ({id, title, detail, exception}));

export const starter = {
  sources: [],
  document: {
    comparison: topics.map(([id, title, local, neighbourhood]) => ({id, title, local, neighbourhood})),
    workflows: {
      local: flow([
        ['l1', 'Choose a town or suburb', 'Enter a locality and a support need.', 'Ask before broadening a search.'],
        ['l2', 'Compare services', 'Review coverage, dated evidence and accessibility.', 'Mark missing information as unknown.'],
        ['l3', 'Review an enquiry', 'Choose recipients and fields to disclose.', 'Save a private draft or withdraw.'],
        ['l4', 'Follow up', 'Review the provider response or choose a Care handoff.', 'Offer staffed follow-up if acknowledgement is missing.']
      ]),
      neighbourhood: flow([
        ['n1', 'Draft a request', 'Choose a task and approximate area.', 'Keep a draft private until the participant is ready.'],
        ['n2', 'Exchange offers', 'Use text or AAC to discuss pay, terms and access needs.', 'Pause or ask for assistance when required.'],
        ['n3', 'Review terms', 'Each party chooses whether to accept the same version.', 'A change requires fresh acceptance.'],
        ['n4', 'Confirm the arrangement', 'Check availability and the participant’s preferred fallback.', 'Resolve a conflict before marking the arrangement confirmed.']
      ])
    },
    decisions: [{id:'sample-decision', title:'Choose pilot localities', scope:'Both', status:'Open', owner:'Product', detail:'Agree the catchment in co-design.', evidence:'Document the rationale and recovery options.'}],
    actions: [{id:'sample-action', title:'Rehearse each variant with synthetic data', scope:'Both', status:'Ready', owner:'Co-design', detail:'Test discovery, negotiation and recovery using keyboard, switch and AAC.', evidence:'Record task completion and access barriers.'}],
    risks: [{id:'sample-risk', title:'Unintended disclosure', scope:'Both', status:'Open', owner:'Privacy', detail:'Test previews and recipient-scoped permissions.', evidence:'Confirm that unauthorised participants cannot retrieve private fields.'}],
    integration: [{id:'sample-core', title:'MapAble Core', owner:'Core', local:'Share approved discovery and consent contracts.', neighbourhood:'Share identity, consent and audit contracts for direct support.', status:'Design gate', evidence:'Record the reviewed repository revision and acceptance checks.'}],
    baseline: []
  }
};
