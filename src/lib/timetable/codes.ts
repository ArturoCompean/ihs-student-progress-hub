/** Subject codes are compared without spaces or case: "Ly C" = "LyC", "HIST ORY" = "HISTORY". */
export const codeKey = (c: string) => c.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9/]/gi, "").toLowerCase();
