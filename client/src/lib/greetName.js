// The name Home greets by (« Bonjour, Max. ») and the header's round button shows: the person's
// nickname when they gave one, or else the first word of their full name. Empty when neither is set,
// and Home then asks for the name (components/Home.jsx, AskName).
export function greetName({ name, nickname } = {}) {
  const nick = typeof nickname === "string" ? nickname.trim() : "";
  if (nick) return nick;
  const full = typeof name === "string" ? name.trim() : "";
  return full ? full.split(/\s+/)[0] : "";
}
