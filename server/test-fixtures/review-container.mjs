export function memoryReviewContainer() {
  const documents = new Map();
  let revision = 0;
  const key = (partition, id) => `${partition}/${id}`;
  const save = document => documents.set(key(document.partitionKey, document.id),
    { ...structuredClone(document), _etag: String(++revision) });
  return {
    item(id, partition) {
      return { async read() { return { resource: structuredClone(documents.get(key(partition, id))) }; } };
    },
    items: {
      async create(document) {
        if (documents.has(key(document.partitionKey, document.id))) throw Object.assign(new Error("Conflict"), { code: 409 });
        save(document);
      },
      query(spec, { partitionKey }) {
        return { async fetchAll() {
          const parameter = name => spec.parameters.find(item => item.name === name)?.value;
          return { resources: [...documents.values()].filter(document => document.partitionKey === partitionKey &&
            document.docType === parameter("@type") && (parameter("@head") === undefined || document.body.sequence <= parameter("@head")))
            .map(document => ({ body: structuredClone(document.body) })) };
        } };
      },
      async batch(operations, partition) {
        for (const operation of operations) {
          const existing = documents.get(key(partition, operation.resourceBody.id));
          if (operation.operationType === "Create" ? existing : existing?._etag !== operation.ifMatch) return { code: 412 };
        }
        for (const operation of operations) save(operation.resourceBody);
        return { code: 200, result: operations.map(() => ({ statusCode: 201 })) };
      },
    },
  };
}
