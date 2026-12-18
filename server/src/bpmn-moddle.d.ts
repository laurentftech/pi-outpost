declare module "bpmn-moddle" {
  import type { BpmnBaseElement, BpmnDefinitions } from "bpmn-moddle/types";

  export interface BpmnParseWarning {
    message: string;
    element?: BpmnBaseElement;
    property?: string;
    value?: string;
  }

  export interface BpmnParseResult {
    rootElement: BpmnDefinitions;
    elementsById: Record<string, BpmnBaseElement>;
    references: Array<{ element: BpmnBaseElement; property: string; id: string }>;
    warnings: BpmnParseWarning[];
  }

  export class BpmnModdle {
    fromXML(xml: string): Promise<BpmnParseResult>;
    toXML(element: object, options?: { format?: boolean; preamble?: boolean }): Promise<{ xml: string }>;
    create(type: string, properties?: Record<string, unknown>): any;
  }
}
