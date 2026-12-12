import { createContext, useContext } from "react";
import { ROW_H } from "./lanes";

/** The graphs' row height: `ROW_H`, or a thumb's height where the phone layout provides it. */
export const RowHeightContext = createContext(ROW_H);
export const useRowHeight = () => useContext(RowHeightContext);
