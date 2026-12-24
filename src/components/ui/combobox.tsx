"use client";

import { Combobox as ComboboxPrimitive } from "@base-ui/react/combobox";
import { Input } from "./input";

const Combobox = ComboboxPrimitive.Root;

function ComboboxInput(props: ComboboxPrimitive.Input.Props) {
  return <ComboboxPrimitive.Input data-slot="combobox-input" render={<Input />} {...props} />;
}

function ComboboxList(props: ComboboxPrimitive.List.Props) {
  return <ComboboxPrimitive.List data-slot="combobox-list" {...props} />;
}

function ComboboxItem(props: ComboboxPrimitive.Item.Props) {
  return <ComboboxPrimitive.Item data-slot="combobox-item" {...props} />;
}

export { Combobox, ComboboxInput, ComboboxList, ComboboxItem };
