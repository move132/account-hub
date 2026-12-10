package accountimport

import (
	"bufio"
	"encoding/csv"
	"errors"
	"fmt"
	"io"
	"strings"
)

const MaxRows = 10000

type CSVRecord struct {
	Line   int
	Values []string
}

func (r CSVRecord) Value(index int) string {
	if index < 0 || index >= len(r.Values) {
		return ""
	}
	return strings.TrimSpace(r.Values[index])
}

type CSVReader struct{ reader *csv.Reader }

func NewCSVReader(reader io.Reader) *CSVReader {
	buffered := bufio.NewReader(reader)
	if prefix, _ := buffered.Peek(3); string(prefix) == "\ufeff" {
		_, _ = buffered.Discard(3)
	}
	csvReader := csv.NewReader(buffered)
	csvReader.FieldsPerRecord = -1
	csvReader.TrimLeadingSpace = true
	return &CSVReader{reader: csvReader}
}

func (r *CSVReader) Read() (CSVRecord, error) {
	for {
		values, err := r.reader.Read()
		if errors.Is(err, io.EOF) {
			return CSVRecord{}, io.EOF
		}
		if err != nil {
			var parseError *csv.ParseError
			if errors.As(err, &parseError) {
				return CSVRecord{}, fmt.Errorf("第 %d 行无法解析，请检查逗号和引号", parseError.Line)
			}
			return CSVRecord{}, errors.New("无法读取导入内容")
		}
		if len(values) == 1 && strings.TrimSpace(values[0]) == "" {
			continue
		}
		line, _ := r.reader.FieldPos(0)
		return CSVRecord{Line: line, Values: values}, nil
	}
}
