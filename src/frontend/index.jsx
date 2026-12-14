import React, { useEffect, useState } from "react";
import ForgeReconciler, {
  Box,
  Button,
  Form,
  FormFooter,
  Heading,
  Inline,
  Label,
  Lozenge,
  SectionMessage,
  Stack,
  Strong,
  Text,
  Textfield,
  TextArea,
  useForm,
} from "@forge/react";
import { invoke } from "@forge/bridge";

const when = (iso) => (iso ? new Date(iso).toLocaleDateString() : "");

const DecisionCard = ({ d, showIssue }) => (
  <Box padding="space.100" xcss={{ borderStyle: "solid", borderWidth: "border.width", borderColor: "color.border" }}>
    <Stack space="space.050">
      <Inline space="space.100" alignBlock="center">
        <Strong>{d.title}</Strong>
        {d.status === "superseded" ? <Lozenge appearance="removed">Superseded</Lozenge> : <Lozenge appearance="success">Active</Lozenge>}
        {showIssue && d.issueKey ? <Lozenge>{d.issueKey}</Lozenge> : null}
      </Inline>
      <Text>{d.decision}</Text>
      <Text>Why: {d.rationale}</Text>
      {d.alternatives ? <Text>Rejected: {d.alternatives}</Text> : null}
      <Text>
        {d.decidedBy}, {when(d.decidedAt)}
      </Text>
    </Stack>
  </Box>
);

const RecordForm = ({ onDone }) => {
  const { register, handleSubmit } = useForm();
  const [error, setError] = useState(null);
  const submit = async (values) => {
    const r = await invoke("record", values);
    if (r?.error) setError(r.error);
    else onDone();
  };
  return (
    <Form onSubmit={handleSubmit(submit)}>
      <Label labelFor="title">Title</Label>
      <Textfield {...register("title", { required: true })} />
      <Label labelFor="decision">What was decided</Label>
      <TextArea {...register("decision", { required: true })} />
      <Label labelFor="rationale">Why</Label>
      <TextArea {...register("rationale", { required: true })} />
      <Label labelFor="alternatives">Alternatives rejected (optional)</Label>
      <TextArea {...register("alternatives")} />
      {error ? <SectionMessage appearance="error"><Text>{error}</Text></SectionMessage> : null}
      <FormFooter>
        <Button appearance="primary" type="submit">Save decision</Button>
        <Button appearance="subtle" onClick={onDone}>Cancel</Button>
      </FormFooter>
    </Form>
  );
};

const App = () => {
  const [data, setData] = useState(null);
  const [adding, setAdding] = useState(false);

  const load = () => invoke("getPanel").then(setData);
  useEffect(() => {
    load();
  }, []);

  if (!data) return <Text>Loading decisions...</Text>;
  if (data.error) return <SectionMessage appearance="warning"><Text>{data.error}</Text></SectionMessage>;

  return (
    <Stack space="space.200">
      {data.related.length > 0 ? (
        <SectionMessage appearance="warning" title="Earlier decisions may apply to this work item">
          <Stack space="space.100">
            {data.related.map((d) => (
              <DecisionCard key={d.id} d={d} showIssue />
            ))}
          </Stack>
        </SectionMessage>
      ) : null}

      <Heading size="small">Decisions on this work item</Heading>
      {data.own.length === 0 ? <Text>No decisions recorded here yet.</Text> : null}
      {data.own.map((d) => (
        <DecisionCard key={d.id} d={d} />
      ))}

      {adding ? (
        <RecordForm
          onDone={() => {
            setAdding(false);
            load();
          }}
        />
      ) : (
        <Button onClick={() => setAdding(true)}>Record a decision</Button>
      )}
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
