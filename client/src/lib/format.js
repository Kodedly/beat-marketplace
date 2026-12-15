const naira = new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN" });

// The API stores money as whole kobo (1 naira = 100 kobo)
export const formatNaira = (kobo) => naira.format(kobo / 100);