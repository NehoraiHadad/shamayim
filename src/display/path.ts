/** Whether the address asks for the display page. */
export const isDisplayPath = (pathname: string): boolean => /\/display\/?$/.test(pathname)
