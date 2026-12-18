import { DOMParser, onErrorStopParsing, type Element } from "@xmldom/xmldom";

export type SonosFetch = (url: string, init: {
  method: "POST";
  headers: Record<string, string>;
  body: string;
  redirect: "error";
  signal: AbortSignal;
}) =>
  Promise<Pick<Response, "ok" | "status" | "text">>;

const envelopeNamespace = "http://schemas.xmlsoap.org/soap/envelope/";
const maxXmlLength = 2_000_000;

export function xmlRoot(xml: string): Element {
  if (!xml || xml.length > maxXmlLength || /<!DOCTYPE/i.test(xml)) {
    throw new Error("Sonos returned unsupported XML.");
  }
  try {
    const root = new DOMParser({ onError: onErrorStopParsing }).parseFromString(xml, "text/xml").documentElement;
    if (root) return root;
  } catch {
    throw new Error("Sonos returned malformed XML.");
  }
  throw new Error("Sonos XML has no document element.");
}

export function children(element: Element): Element[] {
  return Array.from(element.childNodes).filter((node): node is Element => node.nodeType === 1);
}

export function field(element: Element, name: string): string | undefined {
  const matches = children(element).filter(child => child.localName === name);
  if (matches.length > 1 || (matches[0] && children(matches[0]).length > 0)) {
    throw new Error(`Sonos returned an invalid ${name} field.`);
  }
  return matches[0]?.textContent?.trim();
}

export function readSoapResponse(xml: string, service: string, action: string): Element {
  const root = xmlRoot(xml);
  const bodies = children(root).filter(child => child.localName === "Body" && child.namespaceURI === envelopeNamespace);
  const responses = bodies.length === 1 ? children(bodies[0]!) : [];
  const response = responses[0];
  if (root.localName !== "Envelope" || root.namespaceURI !== envelopeNamespace ||
      responses.length !== 1 || response?.localName !== `${action}Response` || response.namespaceURI !== service) {
    throw new Error(`Sonos did not confirm ${action}.`);
  }
  return response;
}

export async function postSonosSoap(
  host: string,
  path: string,
  service: string,
  action: string,
  args: Record<string, string>,
  fetchFn: SonosFetch,
  timeoutMs = 6000,
): Promise<string> {
  const parameters = Object.entries(args).map(([name, value]) => {
    const escaped = value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    return `<${name}>${escaped}</${name}>`;
  }).join("");
  const body = `<?xml version="1.0" encoding="utf-8"?>
<s:Envelope xmlns:s="${envelopeNamespace}" s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/">
<s:Body><u:${action} xmlns:u="${service}">${parameters}</u:${action}></s:Body></s:Envelope>`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchFn(`http://${host}:1400${path}`, {
      method: "POST",
      headers: {
        "Content-Type": "text/xml; charset=utf-8",
        SOAPAction: `"${service}#${action}"`,
      },
      body,
      redirect: "error",
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(`Sonos returned HTTP ${response.status} for ${action}.`);
    const xml = await response.text();
    if (controller.signal.aborted) throw new Error(`Sonos request timed out during ${action}.`);
    return xml;
  } catch (error) {
    if (controller.signal.aborted) {
      const request = service.endsWith(":AVTransport:1") ? "transport request" : "request";
      throw new Error(`Sonos ${request} timed out.`);
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}
