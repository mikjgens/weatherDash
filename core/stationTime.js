// The hourly forecast starts at midnight in Clermont, even for remote listeners.
const eastern = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'America/New_York', hourCycle: 'h23', hour: '2-digit', minute: '2-digit'
});
function stationTime(now = new Date()) {
  const [hour, minute] = eastern.format(now).split(':');
  return { hour, minute };
}
module.exports = stationTime;
