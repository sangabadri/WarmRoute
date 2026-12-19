function indexNamesById(records) {
  return new Map(records.map((record) => [record.id, record.name]));
}

function enrichRecord(record, names, speedKmh) {
  return {
    ...record,
    supplyName: names.supplies.get(record.supplyId) || "Supply",
    requestName: names.requests.get(record.requestId) || "Shelter",
    volunteerName: names.volunteers.get(record.volunteerId) || "Volunteer",
    speedKmh,
  };
}

/**
 * Project a raw backend dashboard snapshot into pre-joined display records
 * so UI modules never duplicate joins, free-stock math, or status filtering.
 */
export function projectDashboard(data) {
  const speedKmh = data.constraints.assumedSpeedKmh;
  const names = {
    supplies: indexNamesById(data.supplies),
    requests: indexNamesById(data.requests),
    volunteers: indexNamesById(data.volunteers),
  };

  const ledgerRows = data.supplies.map((supply) => ({
    id: supply.id,
    name: supply.name,
    onHand: supply.onHand,
    reserved: supply.reserved,
    protected: supply.protected,
    free: supply.onHand - supply.reserved - supply.protected,
  }));

  const offers = data.proposals.map((proposal) => ({
    ...enrichRecord(proposal, names, speedKmh),
    candidates: proposal.candidates?.length ? proposal.candidates : null,
  }));

  const enrichedDeliveries = data.deliveries.map((delivery) =>
    enrichRecord(delivery, names, speedKmh),
  );
  const activeDeliveries = enrichedDeliveries.filter(
    (delivery) => delivery.status !== "Cancelled",
  );
  const cancelledDeliveries = enrichedDeliveries.filter(
    (delivery) => delivery.status === "Cancelled",
  );

  return {
    summary: data.summary,
    reservePercent: data.reservePercent,
    constraints: data.constraints,
    requests: data.requests,
    ledgerRows,
    offers,
    activeDeliveries,
    cancelledDeliveries,
    boardItems: [...offers, ...activeDeliveries, ...cancelledDeliveries],
  };
}
