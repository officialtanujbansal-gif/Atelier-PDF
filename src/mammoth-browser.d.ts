declare module 'mammoth/mammoth.browser' {
  interface MammothResult {
    value: string;
    messages: Array<{ type: string; message: string }>;
  }
  interface MammothBrowserModule {
    convertToHtml(input: { arrayBuffer: ArrayBuffer }): Promise<MammothResult>;
    extractRawText(input: { arrayBuffer: ArrayBuffer }): Promise<MammothResult>;
  }
  const mammothBrowser: MammothBrowserModule;
  export default mammothBrowser;
}
