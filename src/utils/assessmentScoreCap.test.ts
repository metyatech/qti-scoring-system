import { describe, expect, it } from 'vitest';
import { parseAssessmentScoreCap } from 'qti-xml-core';

describe('parseAssessmentScoreCap integration', () => {
  it('does not infer a manual cap from the SCORE normal-maximum', () => {
    const xml = `<qti-assessment-test xmlns="http://www.imsglobal.org/xsd/imsqti_v3p0">
      <qti-outcome-declaration identifier="SCORE" cardinality="single" base-type="float" normal-maximum="120" />
    </qti-assessment-test>`;
    expect(parseAssessmentScoreCap(xml)).toBeUndefined();
  });

  it('fails closed for invalid and duplicate direct cap markers', () => {
    const declaration = '<qti-outcome-declaration identifier="SCORE_CAP" cardinality="single" base-type="float"><qti-default-value><qti-value>0</qti-value></qti-default-value></qti-outcome-declaration>';
    expect(() => parseAssessmentScoreCap(`<qti-assessment-test xmlns="http://www.imsglobal.org/xsd/imsqti_v3p0">${declaration}</qti-assessment-test>`)).toThrow(/SCORE_CAP/);
    expect(() => parseAssessmentScoreCap(`<qti-assessment-test xmlns="http://www.imsglobal.org/xsd/imsqti_v3p0">${declaration}${declaration}</qti-assessment-test>`)).toThrow(/SCORE_CAP/);
  });
});
