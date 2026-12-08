export const APP_ROUTES: string[];
export function isKnownPath(pathname: string): boolean;
export function isSpaFallback(html: string): boolean;
declare const worker: { fetch(request: Request): Promise<Response> };
export default worker;
