declare module "wink-lemmatizer" {
  const lemmatize: {
    noun: (w: string) => string;
    verb: (w: string) => string;
    adjective: (w: string) => string;
  };
  export default lemmatize;
}
