export function australianDate(value) {
    if (value == null || value === "") return "";
    const text = String(value), iso = text.match(/^(\d{4})-(\d{2})-(\d{2})$/), au = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/);
    if (iso) return `${iso[3]}/${iso[2]}/${iso[1].slice(-2)}`;
    if (au) return `${au[1].padStart(2,"0")}/${au[2].padStart(2,"0")}/${au[3].slice(-2)}`;
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return text;
    return `${String(date.getDate()).padStart(2,"0")}/${String(date.getMonth()+1).padStart(2,"0")}/${String(date.getFullYear()).slice(-2)}`;
  }
export function australianDateTime(value) {
    if (value == null || value === "") return "";
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? String(value) : `${australianDate(date)} ${date.toLocaleTimeString("en-AU",{hour:"2-digit",minute:"2-digit"})}`;
  }
